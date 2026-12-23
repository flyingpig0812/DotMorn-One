export type TaskRepeat = 'daily' | 'weekly' | 'monthly';
export type TaskRecurrence = { frequency: TaskRepeat; anchorDay: number; generated: boolean };

const dayMs = 24 * 60 * 60 * 1000;
const suffix = / 📅 (\d{4}-\d{2}-\d{2}) <!-- mynode-repeat:v1 (daily|weekly|monthly) ([1-9]|[12][0-9]|3[01]) (pending|generated) -->$/u;

export function isTaskDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function isTaskRepeat(value: unknown): value is TaskRepeat {
  return value === 'daily' || value === 'weekly' || value === 'monthly';
}

export function readTaskRecurrence(line: string) {
  const match = suffix.exec(line);
  if (!match) return null;
  const [, dueDate, frequency, anchorDay, status] = match;
  if (!isTaskDate(dueDate) || !isTaskRepeat(frequency)) return null;
  const recurrence: TaskRecurrence = { frequency, anchorDay: Number(anchorDay), generated: status === 'generated' };
  return { dueDate, recurrence, start: match.index };
}

export function taskRecurrenceSuffix(dueDate: string, rule: TaskRecurrence) {
  const status = rule.generated ? 'generated' : 'pending';
  return ` 📅 ${dueDate} <!-- mynode-repeat:v1 ${rule.frequency} ${rule.anchorDay} ${status} -->`;
}

function monthlyDate(reference: Date, monthOffset: number, anchorDay: number) {
  const date = new Date(reference);
  const month = reference.getUTCMonth() + monthOffset;
  date.setUTCMonth(month + 1, 0);
  date.setUTCDate(Math.min(anchorDay, date.getUTCDate()));
  return date;
}

export function nextTaskDate(dueDate: string, today: string, rule: TaskRecurrence): string | null {
  // 使用 UTC 表示日历日期，计算周期时不受夏令时小时数影响。
  const start = Date.parse(dueDate + 'T00:00:00.000Z');
  const cutoff = Math.max(start, Date.parse(today + 'T00:00:00.000Z'));
  let next: Date;
  if (rule.frequency === 'monthly') {
    const reference = new Date(cutoff);
    next = monthlyDate(reference, 0, rule.anchorDay);
    if (+next <= cutoff) next = monthlyDate(reference, 1, rule.anchorDay);
  } else {
    const period = dayMs * (rule.frequency === 'weekly' ? 7 : 1);
    next = new Date(start + (Math.floor((cutoff - start) / period) + 1) * period);
  }
  return Number.isFinite(+next) && next.getUTCFullYear() <= 9999 ? next.toISOString().slice(0, 10) : null;
}
