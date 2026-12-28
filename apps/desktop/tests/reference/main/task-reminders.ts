import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { TaskDeadlineCounts, TaskReminderSettings, TaskReminderState } from '../../../src/shared/contracts.ts';

type StoredReminder = { version: 1; snoozeUntil?:number; settings: TaskReminderSettings; lastDate: string | null };

const defaultRecord: StoredReminder = { version: 1, settings: { enabled: false, time: '09:00' }, lastDate: null };
const datePattern = /^\d{4}-\d{2}-\d{2}$/u;

function settingsFrom(value: unknown): TaskReminderSettings | null {
  if (!value || typeof value !== 'object') return null;
  const { enabled, time, systemNotification } = value as Partial<TaskReminderSettings>;
  if (typeof enabled !== 'boolean' || typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(time)) {
    return null;
  }
  if (systemNotification !== undefined && typeof systemNotification !== 'boolean') return null;
  return systemNotification ? { enabled, time, systemNotification: true } : { enabled, time };
}

async function readRecord(file: string): Promise<StoredReminder> {
  try {
    if ((await fs.stat(file)).size > 4096) return defaultRecord;
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    const settings = settingsFrom(stored?.settings);
    if (stored?.version === 1 && settings) {
      const lastDate = typeof stored.lastDate === 'string' && datePattern.test(stored.lastDate) ? stored.lastDate : null;
      return { version: 1, settings, lastDate,...Number.isFinite(stored.snoozeUntil)?{snoozeUntil:stored.snoozeUntil}:{} };
    }
  } catch {
    // 首次使用或本机配置损坏时，从关闭状态开始。
  }
  return defaultRecord;
}

export class TaskReminders {
  readonly root: string;
  private readonly file: string;
  private record: StoredReminder;
  private summary: TaskReminderState['summary'] = null;

  private constructor(root: string, file: string, record: StoredReminder) {
    this.root = root;
    this.file = file;
    this.record = record;
  }

  static async open(userData: string, root: string) {
    const key = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex');
    const file = path.join(userData, 'workspace-task-reminders', key + '.json');
    return new TaskReminders(root, file, await readRecord(file));
  }

  state(): TaskReminderState {
    return { root: this.root, settings: this.record.settings, summary: this.summary };
  }

  private async write(record: StoredReminder) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const temporary = this.file + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporary, JSON.stringify(record), { flag: 'wx' });
      await fs.rename(temporary, this.file);
      this.record = record;
    } finally {
      await fs.unlink(temporary).catch(() => {});
    }
  }

  async setSettings(value: unknown) {
    const settings = settingsFrom(value);
    if (!settings) throw new Error('请输入有效的提醒时间。');
    await this.write({ ...this.record, settings, snoozeUntil:settings.enabled?this.record.snoozeUntil:undefined });
    if (!settings.enabled) this.summary = null;
  }

  async snooze(date:string,now=new Date()){
    if(this.summary?.date!==date||date!==now.toLocaleDateString('sv-SE'))return;
    await this.write({...this.record,snoozeUntil:now.getTime()+15*60000});
    this.summary=null;
  }

  dismiss(date: string) {
    if (this.summary?.date === date) this.summary = null;
  }

  // 主进程串行执行检查与设置保存，同一天只持久化一次提醒记录。
  async check(now: Date, countTasks: (date: string) => TaskDeadlineCounts | null) {
    const date = now.toLocaleDateString('sv-SE');
    const time = now.toTimeString().slice(0, 5);
    const expired = this.summary !== null && this.summary.date !== date;
    if (expired) this.summary = null;

    const pending=this.record.lastDate===date&&this.record.snoozeUntil!==undefined;
    if(pending&&now.getTime()<this.record.snoozeUntil!)return expired;
    if (!this.record.settings.enabled ||
        (!this.summary && !pending && (time < this.record.settings.time || this.record.lastDate === date))) return expired;
    const counts = countTasks(date);
    if (!counts) return expired;
    const { dueToday, overdue } = counts;
    if (!this.summary) {
      if (!dueToday && !overdue) return expired;
      await this.write({ ...this.record, lastDate: date, snoozeUntil:undefined });
    } else if (this.summary.dueToday === dueToday && this.summary.overdue === overdue) {
      return expired;
    }
    this.summary = dueToday || overdue ? { date, dueToday, overdue } : null;
    return true;
  }
}
