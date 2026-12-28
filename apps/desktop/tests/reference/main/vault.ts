import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { type TaskAnchor, type BatchTaskOp,type BatchTaskResult,isInboxFile, inboxMarker as taskInboxMarker, inboxPaths, isInboxPath, taskInboxPath, type BatchNotePropertyChange, type Entry, type Note, type NotePropertyChange, type SaveResult, type TaskChange, type TaskDraft, type TaskEdit, type TaskImportEntry, type TaskInboxEdit, type TaskInboxMove, type TaskInboxMutation, type TaskItem } from '../../../src/shared/contracts.ts';
import { parseCanvas } from '../../../src/shared/workbench.ts';
import { extractTasks } from '../../../src/shared/markdown-knowledge.ts';
import { expandTemplate, isTemplate, noteTitle } from '../../../src/shared/knowledge.ts';
import { attachmentType } from '../../../src/shared/file-management.ts';
import { isTaskDate, isTaskRepeat, nextTaskDate, readTaskRecurrence, taskRecurrenceSuffix } from '../../../src/shared/task-recurrence.ts';
import { readNoteProperty, replaceNoteProperty } from './note-properties.ts';
import { baseFileLimit } from '../../../src/shared/bases.ts';

const noteLimit = 4 * 1024 * 1024;
const imageLimit = 12 * 1024 * 1024;

const imageTypes: Record<string, string> = {
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp':'image/bmp','.ico':'image/x-icon','.svg':'image/svg+xml',
};

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

function toNote(bytes: Buffer): Note {
  // 严格解码，避免把其他编码的原文转成替换字符后写回。
  return {
    text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
    revision: createHash('sha256').update(bytes).digest('hex'),
  };
}

async function readLimited(file: string, limit: number): Promise<Buffer> {
  const info = await fs.stat(file);
  if (!info.isFile()) throw new Error('目标不是普通文件。');
  if (info.size > limit) throw new Error('文件大小超出当前版本的处理上限。');
  const bytes = await fs.readFile(file);
  if (bytes.length > limit) throw new Error('文件大小超出当前版本的处理上限。');
  return bytes;
}

export function validateSegment(segment: string) {
  if (!segment || segment.startsWith('.') || /[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(segment) ||
      /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(segment)) {
    throw new Error('文件名包含 Windows 保留名称、特殊字符或隐藏路径。');
  }
}

export function vaultChild(folder: string, name: string) {
  if (typeof folder !== 'string' || typeof name !== 'string') throw new Error('无效的目标路径。');
  validateSegment(name);
  return folder ? folder + '/' + name : name;
}

function taskLineWithPrefix(prefix: string, draft: TaskDraft, completed = false, previous?: Pick<TaskItem, 'dueDate' | 'recurrence'>) {
  if (!draft || typeof draft.text !== 'string') throw new Error('任务内容不能为空。');
  const text = draft.text.trim();
  if (!text || text.length > 500 || /[\r\n\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(text) ||
      /(?:^|\s)(?:📅|⏫|🔼|🔽|#(?:项目|project)\/)/u.test(text) || text.includes('<!-- mynode-repeat:')) {
    throw new Error('任务内容须为 1 到 500 个字符的单行文本，不能包含任务属性标记。');
  }
  if (draft.dueDate !== null && (typeof draft.dueDate !== 'string' || !isTaskDate(draft.dueDate))) {
    throw new Error('截止日期无效，请使用 YYYY-MM-DD 格式。');
  }
  const previousRule = previous?.recurrence;
  const repeat = draft.repeat === undefined ? previousRule?.frequency ?? null : draft.repeat;
  if (repeat !== null && !isTaskRepeat(repeat)) throw new Error('任务重复规则无效。');
  if (repeat && !draft.dueDate) throw new Error('设置重复时需要填写截止日期。');
  if (previousRule?.generated && repeat !== previousRule.frequency) {
    throw new Error('本次任务已生成下次，请在下次任务中调整重复规则。');
  }
  const priorities = new Set(['high', 'medium', 'low']);
  if (draft.priority !== null && !priorities.has(draft.priority)) throw new Error('任务优先级无效。');
  let project = draft.project;
  if (project !== null) {
    if (typeof project !== 'string') throw new Error('项目名称无效。');
    project = project.trim();
    if (!project || project.length > 80 || !/^[\p{L}\p{N}_/-]+$/u.test(project)) {
      throw new Error('项目名称只能包含中英文、数字、下划线、斜线和连字符。');
    }
  }
  const metadata = [
    draft.dueDate && !repeat ? '📅 ' + draft.dueDate : null,
    draft.priority === 'high' ? '⏫' : draft.priority === 'medium' ? '🔼' : draft.priority === 'low' ? '🔽' : null,
    project ? '#项目/' + project : null,
  ].filter((item): item is string => Boolean(item));
  const line = `${prefix}[${completed ? 'x' : ' '}] ${text}${metadata.length ? ' ' + metadata.join(' ') : ''}`;
  if (!repeat || !draft.dueDate) return line;
  const keepAnchor = previousRule?.frequency === repeat && (previous?.dueDate === draft.dueDate || previousRule.generated);
  return line + taskRecurrenceSuffix(draft.dueDate, {
    frequency: repeat,
    anchorDay: keepAnchor ? previousRule.anchorDay : Number(draft.dueDate.slice(-2)),
    generated: previousRule?.generated ?? false,
  });
}

function taskLine(draft: TaskDraft, completed = false, previous?: Pick<TaskItem, 'dueDate' | 'recurrence'>) {
  return taskLineWithPrefix('- ', draft, completed, previous);
}

function lineRange(source: string, lineNumber: number) {
  let line = 1;
  let start = 0;
  while (line < lineNumber) {
    const newline = /\r\n|\r|\n/u.exec(source.slice(start));
    if (!newline || newline.index === undefined) return null;
    start += newline.index + newline[0].length;
    line++;
  }
  let end = source.length;
  for (let index = start; index < source.length; index++) {
    if (source[index] === '\r' || source[index] === '\n') { end = index; break; }
  }
  const newlineLength = source[end] === '\r' && source[end + 1] === '\n' ? 2
    : source[end] === '\r' || source[end] === '\n' ? 1 : 0;
  return { start, end, after: end + newlineLength };
}

function removeLine(source: string, lineNumber: number) {
  const range = lineRange(source, lineNumber);
  if (!range) return source;
  if (range.after > range.end) return source.slice(0, range.start) + source.slice(range.after);
  const previousBreak = /\r\n|\r|\n$/u.exec(source.slice(0, range.start))?.[0].length ?? 0;
  return source.slice(0, range.start - previousBreak) + source.slice(range.end);
}

export class Vault {
  readonly root: string;

  private constructor(root: string) {
    this.root = root;
  }

  statistics?:(file:string,before:string,after:string)=>Promise<undefined|((ok:boolean)=>Promise<void>)>;
  statisticsMove?:(from:string,to:string)=>Promise<void>;
  statisticsFailed=false;
  snapshot?: (reason:string,files:string[])=>Promise<void>;
  static async open(root: string) {
    const resolved = await fs.realpath(root);
    if (!(await fs.stat(resolved)).isDirectory()) throw new Error('笔记库必须是文件夹。');
    return new Vault(resolved);
  }

  // 每个路径段都必须留在选定目录内。跳过链接和目录联接，防止读取到库外文件。
  async resolve(relative: string, allowMissing = false) {
    if (typeof relative !== 'string') throw new Error('无效的笔记路径。');
    const segments = relative.split('/');
    let current = this.root;
    if (await fs.realpath(this.root) !== this.root) throw new Error('笔记库路径已发生变化，请重新打开。');
    for (const [index, segment] of segments.entries()) {
      validateSegment(segment);
      current = path.join(current, segment);
      try {
        const info = await fs.lstat(current);
        if (info.isSymbolicLink()) throw new Error('笔记库不读取符号链接或目录联接。');
        const resolved = await fs.realpath(current);
        const relativeToRoot = path.relative(this.root, resolved);
        if (relativeToRoot === '..' || relativeToRoot.startsWith('..' + path.sep) || path.isAbsolute(relativeToRoot)) {
          throw new Error('文件位于笔记库之外。');
        }
      } catch (error) {
        if (allowMissing && index === segments.length - 1 && isMissing(error)) return current;
        throw error;
      }
    }
    return current;
  }

  exclude?:(path:string,file?:boolean)=>boolean;
  excluded?:()=>void;
  private async scan(directory: string, prefix = '', shallow=false, issue?:(file:string)=>void): Promise<Entry[]> {
    const items = await fs.readdir(directory, { withFileTypes: true });
    const entries: Entry[] = [];
    for (const item of items) {
      if(item.isDirectory()&&this.exclude?.(prefix+item.name)){this.excluded?.();continue}
      try {
        validateSegment(item.name);
      } catch {
        continue;
      }
      const relative = prefix + item.name;
      if (item.isDirectory()) {
        try {
          const folder = await this.resolve(relative);
          entries.push({ name: item.name, path: relative, children: shallow ? [] : await this.scan(folder, relative + '/') });
        } catch (error) {
          issue?.(relative);
          // 某个子目录在刷新时被删除或暂不可访问时，其余笔记仍可浏览。
          if (!isMissing(error) && (error as NodeJS.ErrnoException)?.code !== 'EACCES') throw error;
        }
      } else if (item.isFile() && (/\.(md|canvas|base)$/i.test(item.name) || attachmentType(item.name))) {
        const managed = isInboxPath(relative) && await this.hasInbox(relative);
        entries.push({ ...(managed ? { managed: true } : {}), name: item.name.replace(/\.(md|canvas|base)$/i, ''), path: relative });
      }
    }
    return entries.sort((a, b) => Number(Boolean(b.children)) - Number(Boolean(a.children)) ||
      a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  }

  async level(relative:string,issue?:(file:string)=>void) {
    const folder=relative?await this.resolve(relative):this.root;
    if(await fs.realpath(folder)!==folder)throw Error('目录已变化');
    return this.scan(folder,relative?relative+'/':'',true,issue);
  }

  async list() {
    if (await fs.realpath(this.root) !== this.root) throw new Error('笔记库路径已发生变化，请重新打开。');
    return this.scan(this.root);
  }

  async indexFile(relative:string,previous?:string){
    const file=await this.resolve(relative);
    const info=await fs.stat(file,{bigint:true});
    if(!info.isFile()||info.size>BigInt(noteLimit))throw Error('目标无法索引。');
    const stamp=[info.size,info.mtimeNs,info.ctimeNs,info.ino].join(':');
    if(previous===stamp)return {stamp,note:null};
    const bytes=await fs.readFile(file);
    if(bytes.length>noteLimit)throw Error('目标超出笔记限制。');
    return {stamp,note:toNote(bytes)};
  }

  async noteStamp(relative: string) {
    const info = await fs.stat(await this.resolve(relative), { bigint: true });
    if (!info.isFile()) throw new Error('目标不是普通笔记文件。');
    return [info.size, info.mtimeNs, info.ctimeNs, info.ino].join(':');
  }

  async createFromTemplate(name: string, template: string, folder = '') {
    if (typeof name !== 'string' || typeof template !== 'string' || !isTemplate(template)) {
      throw new Error('请选择 Templates 目录中的 Markdown 模板。');
    }
    const note = await this.read(template);
    if (!note) throw new Error('模板已移动或删除，请重新选择。');
    return this.create(name, expandTemplate(note.text, noteTitle(name.trim())), folder);
  }

  async read(relative: string) {
    if (!/\.(md|canvas)$/i.test(relative)) throw new Error('请选择 Markdown 或白板文件。');
    try {
      return toNote(await readLimited(await this.resolve(relative), noteLimit));
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async create(name: string, text = '', folder = '') {
    if (typeof name !== 'string' || typeof text !== 'string') throw new Error('无效的笔记内容。');
    const title = name.trim().replace(/\.md$/i, '');
    validateSegment(title);
    return this.createFile(vaultChild(folder, title + '.md'), text);
  }

  async createMarkdown(relative: string, text: string) {
    if (typeof relative !== 'string' || !/\.md$/iu.test(relative) || typeof text !== 'string') {
      throw new Error('无效的 Markdown 笔记路径或内容。');
    }
    relative.split('/').forEach(validateSegment);
    return this.createFile(relative, text);
  }

  async createCanvas(name: string, content?: string, folder = '') {
    if (typeof name !== 'string') throw new Error('无效的白板名称。');
    const title = name.trim().replace(/\.canvas$/i, '');
    validateSegment(title);
    const text = content ?? '{ "nodes": [], "edges": [] }\n';
    if (typeof text !== 'string') throw new Error('无效的白板内容。');
    parseCanvas(text);
    return this.createFile(vaultChild(folder, title + '.canvas'), text);
  }

  async readBase(relative: string) {
    const current = await this.readBaseSnapshot(relative);
    if (!current) throw new Error('数据库已移动或删除。');
    return current.text;
  }

  async readBaseSnapshot(relative: string): Promise<Note | null> {
    if (typeof relative !== 'string' || !/\.base$/iu.test(relative)) throw new Error('请选择 .base 数据库文件。');
    try {
      return toNote(await readLimited(await this.resolve(relative), baseFileLimit));
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async saveBase(relative: string, text: string, expected: string) {
    if (typeof text !== 'string' || typeof expected !== 'string') throw new Error('无效的数据库保存请求。');
    const current = await this.readBaseSnapshot(relative);
    if (!current || current.revision !== expected) return { ok: false as const, current };
    return this.replaceVersion(relative, current, text, baseFileLimit, () => this.readBaseSnapshot(relative));
  }

  async createBase(name: string, folder = '') {
    if (typeof name !== 'string') throw new Error('无效的数据库名称。');
    const title = name.trim().replace(/\.base$/iu, '');
    validateSegment(title);
    const relative = vaultChild(folder, title + '.base');
    await this.createFile(relative, 'filters: \'file.ext == "md"\'\nviews:\n  - type: table\n    name: 表格\n    order:\n      - file.name\n');
    return { path: relative };
  }

  async today(template?: string) {
    const now = new Date();
    const date = expandTemplate('{{date}}', '', now);
    const folder = await this.resolve('Daily', true);
    await fs.mkdir(folder).catch((error) => {
      if (error.code !== 'EEXIST') throw error;
    });
    const relative = 'Daily/' + date + '.md';
    const existing = await this.read(relative);
    if (existing) return { path: relative, note: existing };

    let text = '# ' + date + '\n';
    if (template) {
      if (!isTemplate(template)) throw new Error('请选择 Templates 目录中的 Markdown 模板。');
      const note = await this.read(template);
      if (!note) throw new Error('找不到日记模板，请重新选择。');
      text = expandTemplate(note.text, date, now);
    }
    try {
      return await this.createFile(relative, text);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const note = await this.read(relative);
      if (!note) throw error;
      return { path: relative, note };
    }
  }

  private async createFile(relative: string, text: string) {
    const destination = await this.resolve(relative, true);
    const bytes = Buffer.from(text);
    if (bytes.length > noteLimit) throw new Error('笔记超出 4 MiB 上限。');
    // 用独占方式打开，复制或新建同名笔记时不覆盖已有文件。
    const file = await fs.open(destination, 'wx');
    try {
      await file.writeFile(bytes);
      await file.sync();
    } catch (error) {
      await file.close().catch(() => {});
      await fs.unlink(destination).catch(() => {});
      throw error;
    }
    await file.close();
    return { path: relative, note: toNote(bytes) };
  }

  async hasInbox(file?:string):Promise<boolean> {
    if(!file) return (await this.managedInboxes()).length>0;
    const note=await this.read(file);
    return !!note && isInboxFile(file,note.text);
  }

  private async managedInboxes() {
    const found:string[]=[];
    for(const file of inboxPaths) if(await this.hasInbox(file))found.push(file);
    return found;
  }

  // 新增、导入才使用首选收件箱。编辑、排序、清理始终绑定到任务原来的文件。
  chooseInbox?: (files:string[])=>Promise<string>;
  private preferredInbox?:string;
  async inboxForAppend() {
    const found=await this.managedInboxes();
    if(found.length<2) {
      this.preferredInbox=undefined;
      return found[0]??taskInboxPath;
    }
    if(this.preferredInbox && found.includes(this.preferredInbox))return this.preferredInbox;
    const selected=await this.chooseInbox?.(found);
    if(!selected || !found.includes(selected))throw Error('存在多个任务收件箱，请先选择写入位置。');
    this.preferredInbox=selected;
    return selected;
  }

  async guardInbox(relative: string) {
    const name=relative.toLowerCase();
    const file=inboxPaths.find(p=>p.toLowerCase()===name || path.posix.dirname(p).toLowerCase()===name);
    if(file && await this.hasInbox(file))throw Error('该位置包含任务收件箱，请在任务清单中管理。');
  }

  private async ensureTaskInbox(file:string) {
    if(!isInboxPath(file))throw Error('任务收件箱路径无效。');
    const taskInboxFolder=path.posix.dirname(file);
    if(file!==taskInboxPath && !await this.hasInbox(file))throw Error('原任务收件箱已变化，请刷新。');
    const directory = await this.resolve(taskInboxFolder, true);
    await fs.mkdir(directory).catch((error) => {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    });
    const info = await fs.lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('任务收件箱目录路径已被其他文件占用。');
    await this.resolve(taskInboxFolder);
    const existing = await this.read(file);
    if (existing) {
      if (!isInboxFile(file,existing.text)) throw new Error('任务收件箱路径已存在普通笔记，未覆盖该文件。');
      return existing;
    }
    try {
      return (await this.createMarkdown(file, `${taskInboxMarker}\n# 任务收件箱\n`)).note;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const raced = await this.read(file);
      if (!raced || !isInboxFile(file,raced.text)) throw new Error('任务收件箱路径已被其他文件占用，未覆盖该文件。');
      return raced;
    }
  }

  private async inboxTask(change: TaskInboxMutation) {
    if (!change || change.root !== this.root || !isInboxPath(change.path) ||
        typeof change.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(change.revision) ||
        !Number.isSafeInteger(change.offset) || change.offset < 0) {
      throw new Error('任务收件箱来源无效，请返回任务中心重新操作。');
    }
    const current = await this.read(change.path);
    if (!current) return { ok: false as const, current: null, task: null, range: null };
    if (!isInboxFile(change.path,current.text)) throw new Error('任务收件箱标记无效，已停止修改。');
    if (current.revision !== change.revision) return { ok: false as const, current, task: null, range: null };
    const task = extractTasks(current.text).find((item) => item.offset === change.offset);
    if (!task) return { ok: false as const, current, task: null, range: null };
    const range = lineRange(current.text, task.line);
    if (!range || (task.depth??0)>1 || !/^(?:  )?- \[[ xX]\] .+$/u.test(current.text.slice(range.start, range.end))) {
      throw new Error('仅可在任务收件箱中管理独立任务行。');
    }
    return { ok: true as const, current, task, range };
  }

  async createInboxTask(root: string, draft: TaskDraft, destination?:string): Promise<SaveResult> {
    if (root !== this.root) throw new Error('当前笔记库已切换。');
    const line = taskLine(draft);
    if(draft.parentTask){
      const found=await this.inboxTask({...draft.parentTask,root});
      if(!found.ok)return {ok:false,current:found.current};
      const {current,task}=found;
      if(task.recurrence || draft.repeat || task.parent!==undefined)throw Error('只能在非重复的独立任务下添加一级子任务。');
      const items=extractTasks(current.text);
      const last=items.filter(t=>t.parent===task.offset).at(-1)??task;
      const point=lineRange(current.text,last.line)!.end;
      const eol=current.text.match(/\r\n|\r|\n/)?.[0]??'\n';
      if(items.some(t=>t.depth&&t.depth>1))throw Error('收件箱中有多级任务，请先在来源整理。');
      return this.save(draft.parentTask.path,current.text.slice(0,point)+eol+'  '+line+current.text.slice(point),current.revision);
    }
    const file = destination ?? await this.inboxForAppend();
    const current = await this.ensureTaskInbox(file);
    const newline = /\r\n|\r|\n/u.exec(current.text)?.[0] ?? '\n';
    const hasTasks = extractTasks(current.text).length > 0;
    const endsWithNewline = /(?:\r\n|\r|\n)$/u.test(current.text);
    const separator = endsWithNewline ? (hasTasks ? '' : newline) : (hasTasks ? newline : newline + newline);
    return this.save(file, current.text + separator + line + newline, current.revision);
  }

  async editInboxTask(change: TaskInboxEdit): Promise<SaveResult> {
    const found = await this.inboxTask(change);
    if (!found.ok) return { ok: false, current: found.current };
    if((change.repeat||found.task.recurrence) && (found.task.parent!==undefined||extractTasks(found.current.text).some(t=>t.parent===found.task.offset)))throw Error('重复规则仅支持独立任务。');
    const replacement = (found.task.parent!==undefined?'  ':'') + taskLine(change, found.task.completed, found.task);
    const text = found.current.text.slice(0, found.range.start) + replacement + found.current.text.slice(found.range.end);
    return this.save(change.path, text, found.current.revision);
  }

  async editTask(change: TaskEdit): Promise<SaveResult> {
    if (!change || change.root !== this.root || typeof change.path !== 'string' ||
        !/\.md$/i.test(change.path) || isTemplate(change.path) ||
        typeof change.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(change.revision) ||
        !Number.isSafeInteger(change.offset) || change.offset < 0) {
      throw new Error('任务来源无效，请返回任务中心重新操作。');
    }
    if (isInboxPath(change.path) && await this.hasInbox(change.path)) return this.editInboxTask(change);
    const current = await this.read(change.path);
    if (!current || current.revision !== change.revision) return { ok: false, current };
    const task = extractTasks(current.text).find((item) => item.offset === change.offset);
    if (!task) return { ok: false, current };
    if (!task.editable) throw new Error('该笔记任务包含复杂格式，请打开原笔记编辑。');
    const range = lineRange(current.text, task.line);
    if (!range) return { ok: false, current };
    const originalLine = current.text.slice(range.start, range.end);
    const prefixMatch = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)\[[ xX]\]\s+/u.exec(originalLine);
    if (!prefixMatch) throw new Error('该笔记任务格式不支持直接编辑，请打开原笔记编辑。');
    const replacement = taskLineWithPrefix(prefixMatch[1], { ...change, repeat: change.repeat ?? null }, task.completed, task);
    const text = current.text.slice(0, range.start) + replacement + current.text.slice(range.end);
    return this.save(change.path, text, current.revision);
  }

  async importInboxTasks(root: string, entries: TaskImportEntry[], destination?:string) {
    if (root !== this.root) throw new Error('当前笔记库已切换。');
    if (!Array.isArray(entries) || entries.length > 500) throw new Error('单次导入最多支持 500 条任务。');
    const lines: string[] = [];
    let skipped=0; // 已有完成日期的重复导入项（completedDate）
    const invalid:string[]=[];
    for (const [index,item] of entries.entries()) {
      try {
        if(item.completed!==undefined&&typeof item.completed!=='boolean'||typeof item.text!=='string'||/[\r\n]/.test(item.text))throw Error('任务内容或状态无效');
        if(item.completedDate&&!isTaskDate(item.completedDate))throw Error('无效完成日期');
        const line=taskLine(item, item.completed === true);
        lines.push(item.completed&&item.completedDate&&!line.includes('✅')?line+' ✅ '+item.completedDate:line);
      } catch {
        invalid.push(String(index+1));
      }
    }
    if(invalid.length)throw Error('第 '+invalid.join('、')+' 条任务无效，整批未写入。');
    if (!lines.length) return { ok: true, added: 0, skipped, note: null as Note | null };
    const file = destination ?? await this.inboxForAppend();
    const current = await this.ensureTaskInbox(file);
    const datedImport=new Set(current.text.split(/\r\n?|\n/));
    for(let i=0;i<lines.length;i++){
      if(!lines[i].startsWith('- [x] ')||!lines[i].includes('✅'))continue;
      if(datedImport.has(lines[i])){lines.splice(i--,1);skipped++}
      else datedImport.add(lines[i]);
    }
    if(!lines.length)return {ok:true,added:0,skipped,note:null};
    const newline = /\r\n|\r|\n/u.exec(current.text)?.[0] ?? '\n';
    const hasTasks = extractTasks(current.text).length > 0;
    const endsWithNewline = /(?:\r\n|\r|\n)$/u.test(current.text);
    const separator = endsWithNewline ? (hasTasks ? '' : newline) : (hasTasks ? newline : newline + newline);
    const saved = await this.save(file, current.text + separator + lines.join(newline) + newline, current.revision);
    return saved.ok
      ? { ok: true, added: lines.length, skipped, note: saved.note }
      : { ok: false, added: 0, skipped, note: saved.current };
  }

  async deleteInboxTask(change: TaskInboxMutation): Promise<SaveResult> {
    const found = await this.inboxTask(change);
    if (!found.ok) return { ok: false, current: found.current };
    const items=extractTasks(found.current.text);
    const children=items.filter(t=>t.parent===found.task.offset);
    if(children.some(t => {
      const bounds = lineRange(found.current.text, t.line);
      return !bounds || !/^  - \[[ xX]\] .+$/u.test(found.current.text.slice(bounds.start,bounds.end)) ||
        items.some(x => x.parent===t.offset);
    }))throw Error('无法安全移除复杂嵌套，请检查来源。');
    const result=[found.task,...children].reverse().reduce((text,t)=>removeLine(text,t.line),found.current.text);
    return this.save(change.path,result,found.current.revision);
  }

  async moveInboxTask(change: TaskInboxMove): Promise<SaveResult> {
    const direction = change?.direction;
    if (direction !== 'up' && direction !== 'down' && direction !== 'before' && direction !== 'after') {
      throw new Error('任务排序方向无效。');
    }
    const found = await this.inboxTask(change);
    if (!found.ok) return { ok: false, current: found.current };
    const chunks = found.current.text.split(/(\r\n|\r|\n)/u);
    const all=extractTasks(found.current.text);
    if(all.some(t=>(t.depth??0)>1))throw Error('复杂层级请在来源整理。');
    const tasks = all.filter(t=>t.parent===found.task.parent && /^(?:  )?- \[[ xX]\] .+$/u.test(chunks[(t.line-1)*2]));
    const index = tasks.findIndex((item) => item.offset === found.task.offset);
    if (index < 0) return { ok: false, current: found.current };

    let destination: number;
    if (change.direction === 'before' || change.direction === 'after') {
      if (!Number.isSafeInteger(change.targetOffset) || change.targetOffset < 0) {
        throw new Error('任务排序目标无效。');
      }
      const target = tasks.findIndex((item) => item.offset === change.targetOffset);
      if (target < 0) return { ok: false, current: found.current };
      if (target === index) return { ok: true, note: found.current };
      // 源任务取出后，其后面的目标会前移一位。
      destination = target - (index < target ? 1 : 0) + (change.direction === 'after' ? 1 : 0);
    } else {
      destination = index + (change.direction === 'up' ? -1 : 1);
    }
    if (destination === index || destination < 0 || destination >= tasks.length) {
      return { ok: true, note: found.current };
    }
    // 只重新排列任务行，保留行间说明、空行和原有换行符。
    const rows=tasks.map(t=>{
      const children=all.filter(c=>c.parent===t.offset);
      if(children.some((c,i)=>c.line!==t.line+i+1))throw Error('子任务之间有说明文字，无法安全移动。');
      return {at:(t.line-1)*2,count:1+2*children.length};
    });
    const ordered=rows.map(row=>chunks.slice(row.at,row.at+row.count));
    const [moved]=ordered.splice(index,1);
    ordered.splice(destination,0,moved);
    for(let i=rows.length-1;i>=0;i--)chunks.splice(rows[i].at,rows[i].count,...ordered[i]);
    return this.save(change.path, chunks.join(''), found.current.revision);
  }

  async clearInboxCompleted(root: string, revision: string, path?:string) {
    if (root !== this.root || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)) {
      throw new Error('任务收件箱来源无效，请返回当前笔记库重新操作。');
    }
    const file = path ?? await this.inboxForAppend();
    if(!isInboxPath(file))throw Error('任务收件箱来源无效。');
    const current = await this.read(file);
    if (!current) return { ok: false, current: null, removed: 0 };
    if (!isInboxFile(file,current.text)) throw new Error('任务收件箱标记无效，已停止修改。');
    if (current.revision !== revision) return { ok: false, current, removed: 0 };
    const items=extractTasks(current.text);
    // 只清理本次能完整移除的标准任务。保留含未完成、非标准或多级子项的父行。
    const eligible = new Set<number>();
    for (const task of items) {
      if (!task.completed || (task.depth ?? 0) > 1) continue;
      const range = lineRange(current.text, task.line);
      if (range && /^(?:  )?- \[[xX]\] .+$/u.test(current.text.slice(range.start, range.end))) {
        eligible.add(task.offset);
      }
    }
    const completed = items.filter(task => eligible.has(task.offset) &&
      !items.some(child => child.parent === task.offset &&
        (!eligible.has(child.offset) || items.some(t => t.parent === child.offset)))
    ).sort((a, b) => b.line - a.line);
    if (!completed.length) return { ok: true, current, removed: 0 };
    const text = completed.reduce((source, task) => removeLine(source, task.line), current.text);
    const result = await this.save(file, text, current.revision);
    return { ok: result.ok, current: result.ok ? result.note : result.current, removed: result.ok ? completed.length : 0 };
  }

  async setTask(change: TaskChange, now = new Date()): Promise<SaveResult> {
    if (!change || change.root !== this.root || typeof change.path !== 'string' ||
        !/\.md$/i.test(change.path) || isTemplate(change.path) ||
        typeof change.revision !== 'string' || !/^[a-f0-9]{64}$/.test(change.revision) ||
        !Number.isSafeInteger(change.offset) || change.offset < 0 || typeof change.completed !== 'boolean') {
      throw new Error('任务来源无效，请返回当前笔记库重新操作。');
    }

    const current = await this.read(change.path);
    if (!current || current.revision !== change.revision) return { ok: false, current };
    // 核对位置属于当前文件版本里的任务，不能仅凭 UI 提供的字符位置写入。
    const task = extractTasks(current.text).find((item) => item.offset === change.offset);
    if (!task) return { ok: false, current };
    return this.save(change.path,this.statusText(current,change,task,now),current.revision);
  }

  private statusText(current:Note,change:TaskChange,task:ReturnType<typeof extractTasks>[number],now:Date) {
    if(task.recurrence && (task.parent!==undefined||extractTasks(current.text).some(t=>t.parent===task.offset)))throw Error('嵌套重复任务请检查来源。');
    if (task.completed === change.completed) return current.text;

    if (change.completed && isInboxFile(change.path,current.text) &&
        task.recurrence && !task.recurrence.generated) {
      const range = lineRange(current.text, task.line);
      const line = range ? current.text.slice(range.start, range.end) : '';
      const repeat = readTaskRecurrence(line);
      if (range && line.startsWith('- [ ] ') && repeat) {
        const nextDate = nextTaskDate(repeat.dueDate, now.toLocaleDateString('sv-SE'), repeat.recurrence);
        if (!nextDate) throw new Error('下一次任务的日期超出支持范围。');
        const body = line.slice('- [ ] '.length, repeat.start);
        const completed = '- [x] ' + body + taskRecurrenceSuffix(repeat.dueDate, { ...repeat.recurrence, generated: true });
        const next = '- [ ] ' + body + taskRecurrenceSuffix(nextDate, repeat.recurrence);
        const newline = current.text.slice(range.end, range.after) || /\r\n|\r|\n/u.exec(current.text)?.[0] || '\n';
        const text = current.text.slice(0, range.start) + completed + newline + next + current.text.slice(range.end);
        return text;
      }
    }

    const text = current.text.slice(0, task.offset) + (change.completed ? 'x' : ' ') + current.text.slice(task.offset + 1);
    return text;
  }

  async batchTasks(anchors:TaskAnchor[],op:BatchTaskOp,token?:string):Promise<BatchTaskResult>{
    if(!Array.isArray(anchors)||!anchors.length||!['project','priority','dueDate','completed','delete'].includes(op.field))throw Error('请选择任务和操作。');
    const groups=new Map<string,TaskAnchor[]>();
    for(const a of anchors){
      if(!/\.md$/i.test(a.path)||isTemplate(a.path))throw Error('无效任务来源。');
      const list=groups.get(a.path)??[];
      if(list.some(v=>v.offset===a.offset))throw Error('重复选中同一任务。');
      list.push(a);groups.set(a.path,list);
    }
    const plans:{file:string;revision:string;text:string}[]=[];
    const preview:string[]=[],now=new Date();
    for(const [file,items] of groups){
      const current=await this.read(file);
      if(!current||items.some(t=>t.revision!==current.revision))throw Error(file+' 已变化，请刷新并重新预览。');
      const inbox=isInboxFile(file,current.text),all=extractTasks(current.text);
      let text=current.text;
      for(const a of items.sort((a,b)=>b.offset-a.offset)){
        const t=all.find(t=>t.offset===a.offset);if(!t)throw Error(file+' 位置失效。');
        const r=lineRange(text,t.line)!;
        const line=text.slice(r.start,r.end);
        const error=(reason:string)=>Error(file+' 第 '+t.line+' 行 · '+reason);
        const nested=t.parent!==undefined||all.some(c=>c.parent===t.offset);
        if(t.recurrence&&nested)throw error('重复任务不支持嵌套');
        const oldTail=text.length-r.end;
        if(op.field==='completed'){
          text=this.statusText({...current,text},{...a,root:this.root,completed:op.value==='yes'},t,now);
        }else if(op.field==='delete'){
          if(!inbox || (t.depth??0)>1 || !/^(?:  )?- \[[ xX]\] /.test(line))throw error('仅能删除托管收件箱任务');
          if(all.some(c=>c.parent===a.offset&&!items.some(v=>v.offset===c.offset)))throw error('删除父任务前请明确选中所有子任务');
          text=removeLine(text,t.line);
        }else{
          const prefix=/^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)\[[ xX]\]\s+/u.exec(line);
          if(!prefix||!t.editable||(!inbox&&t.recurrence))throw error('格式复杂，请到来源编辑');
          const draft:TaskDraft={...t,[op.field]:op.value.trim()||null,repeat:t.recurrence?.frequency};
          let replacement=taskLineWithPrefix(prefix[1],draft,t.completed,t);
          if(!inbox){
            // 与任务解析遵循同一分隔规则，保留正文中的图标、路径和标点。
            const marker = op.field==='dueDate' ? /(?<!\S)📅\s*\d{4}-\d{2}-\d{2}(?=\s|$)/gu
              : op.field==='priority' ? /(?<!\S)[⏫🔼🔽](?=\s|$)/gu
              : /(?<!\S)#(?:项目|project)\/[\p{L}\p{N}_/-]+(?=\s|$)/giu;
            const value = op.value.trim() ? replacement.match(marker)?.at(-1) : '';
            if (value === undefined) throw error('无法定位新标记，请检查原文');
            const found=line.match(marker);
            if (Boolean(found) !== Boolean(t[op.field])) throw error('来源格式不明确，请在原文调整');
            if((found?.length??0)>1)throw error('标记不唯一，请在原文调整');
            replacement=found?line.replace(marker,()=>value):line.replace(/\s*$/,m=>(value?' '+value:'')+m);
          }
          text=text.slice(0,r.start)+replacement+text.slice(r.end);
        }
        preview.push(file+' · '+t.line+'\n− '+line+'\n+ '+(op.field==='delete'?'移除':text.slice(r.start,text.length-oldTail)));
      }
      if(Buffer.byteLength(text)>noteLimit)throw Error(file+' 超出大小限制。');
      plans.push({file,text,revision:current.revision});
    }
    const hash=createHash('sha256').update(JSON.stringify(plans)).digest('hex');
    const result:BatchTaskResult={preview,token:hash,done:[],failed:'',remaining:[...groups.keys()]};
    if(!token)return result;
    if(hash!==token)throw Error('预览已失效。');
    await this.snapshot?.('批量任务',result.remaining);
    for(const p of plans){
      result.remaining.shift();
      try{
        const saved=await this.save(p.file,p.text,p.revision);
        if(!saved.ok)throw Error('检测到外部修改。');
        result.done.push(p.file);
      }catch(e){result.failed=p.file+' '+String(e);break}
    }
    return result;
  }

  // 仅合并本进程在同一文件上连续写入的自动快照。外部版本和手动保存打断合并。
  private readonly autoHistory = new Map<string,{ revision:string; since:number }>();

  async save(relative: string, text: string, expected: string, automatic = false): Promise<SaveResult> {
    if (typeof text !== 'string' || typeof expected !== 'string') throw new Error('无效的保存请求。');
    if (/\.canvas$/i.test(relative)) parseCanvas(text);
    const current = await this.read(relative);
    if (!current || current.revision !== expected) return { ok: false, current };
    const previous = this.autoHistory.get(relative);
    const now = Date.now();
    const merge = automatic && previous?.revision===expected && now>=previous.since && now-previous.since<60_000;
    const finish=await this.statistics?.(relative,current.text,text).catch(()=>{this.statisticsFailed=true});
    let result:SaveResult|undefined;
    try{
      result=await this.replaceVersion(relative,current,text,noteLimit,()=>this.read(relative),
        merge ? null : automatic ? '自动保存' : '保存');
    }finally{
      if(finish)await finish(!!result?.ok).catch(()=>{this.statisticsFailed=true});
    }
    if (automatic && result.ok && current.text!==text) {
      this.autoHistory.set(relative,{ revision:result.note.revision, since:merge ? previous.since : now });
    } else if (!automatic || !result.ok) this.autoHistory.delete(relative);
    return result;
  }

  private async replaceVersion(relative: string, current: Note, text: string, limit: number,
    readLatest: () => Promise<Note | null>, snapshotReason: string | null = '保存'): Promise<SaveResult> {
    const bytes = Buffer.from(text);
    if (bytes.length > limit) throw new Error('文件大小超出当前版本的处理上限。');
    if (text === current.text) return { ok: true, note: current };
    const destination = await this.resolve(relative, true);
    const previousMode = (await fs.stat(destination)).mode;
    if ((previousMode & 0o222) === 0) throw new Error('文件为只读，无法保存。');
    if (snapshotReason && this.snapshot) {
      await this.snapshot(snapshotReason,[relative]);
      await this.resolve(relative,true);
    }
    const temporary = path.join(path.dirname(destination), '.mynode-' + randomUUID() + '.tmp');
    try {
      const file = await fs.open(temporary, 'wx', previousMode & 0o777);
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      // 写临时文件期间可能收到外部编辑。替换前再次校验，失败时保留原文。
      const latest = await readLatest();
      if (!latest || latest.revision !== current.revision) return { ok: false, current: latest };
      await fs.rename(temporary, destination);
      return { ok: true, note: toNote(bytes) };
    } finally {
      await fs.unlink(temporary).catch(() => {});
    }
  }

  private readPropertyNote(relative: string) {
    if (typeof relative !== 'string' || !/\.md$/iu.test(relative) || isTemplate(relative)) {
      throw new Error('请选择笔记库中的 Markdown 笔记。');
    }
    return this.read(relative);
  }

  async readNoteProperty(relative: string, field: string) {
    const current = await this.readPropertyNote(relative);
    if (!current) throw new Error('笔记已移动或删除。');
    return { revision: current.revision, value: readNoteProperty(current.text, field) };
  }

  async setNoteProperty(change: NotePropertyChange): Promise<SaveResult> {
    if (!change || change.root !== this.root || typeof change.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(change.revision)) {
      throw new Error('属性来源无效，请返回当前笔记库重新操作。');
    }
    const current = await this.readPropertyNote(change.path);
    if (!current || current.revision !== change.revision) return { ok: false, current };
    const text = replaceNoteProperty(current.text, change.field, change.value);
    return this.save(change.path, text, current.revision);
  }

  async batchSetNoteProperty(change: BatchNotePropertyChange) {
    if (!change || change.root !== this.root || !Array.isArray(change.items) || !change.items.length || change.items.length > 200) {
      throw new Error('批量属性修改请求无效或超出单次 200 篇上限。');
    }
    await this.snapshot?.('批量属性',change.items.map(t=>t.path));
    const updated: { path: string; note: Note }[] = [];
    const conflicts: string[] = [];
    const failed: { path: string; message: string }[] = [];
    const seen = new Set<string>();
    for (const item of change.items) {
      if (!item || typeof item.path !== 'string' || seen.has(item.path)) continue;
      seen.add(item.path);
      try {
        const result = await this.setNoteProperty({
          root: change.root,
          path: item.path,
          field: change.field,
          revision: item.revision,
          value: change.value,
        });
        if (result.ok) updated.push({ path: item.path, note: result.note });
        else conflicts.push(item.path);
      } catch (error) {
        failed.push({ path: item.path, message: error instanceof Error ? error.message : '写入失败。' });
      }
    }
    return { updated, conflicts, failed };
  }

  async image(note: string, source: string) {
    try {
      if (!source || source.startsWith('/') || /[:\\?#]/.test(source)) return null;
      const decoded = decodeURIComponent(source);
      if (decoded.startsWith('/') || /[:\\]/.test(decoded)) return null;
      const relative = path.posix.normalize(path.posix.join(path.posix.dirname(note), decoded));
      const mime = imageTypes[path.extname(relative).toLowerCase()];
      if (!mime) return null;
      const bytes = await readLimited(await this.resolve(relative), imageLimit);
      if(mime==='image/svg+xml'&&(!/^\s*(<\?xml[^>]*>\s*)?<svg\b/i.test(bytes.toString())||/<!|<\s*(script|foreignObject|style|image|use|animate|set|a)\b|\bon\w+\s*=|href\s*=|url\s*\(|@import/i.test(bytes.toString())))return null;
      return 'data:' + mime + ';base64,' + bytes.toString('base64');
    } catch {
      return null;
    }
  }
}
