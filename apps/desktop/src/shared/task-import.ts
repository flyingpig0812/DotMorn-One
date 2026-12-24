import { parse } from 'csv-parse/browser/esm/sync';
import type { TaskDraft, TaskImportEntry } from './contracts.ts';
import { extractTasks } from './markdown-knowledge.ts';
import { isTaskDate } from './task-recurrence.ts';
export function parseTasks(raw: string, existing: string[] = []) {
  const src = raw.replace(/^\uFEFF/, '');
  const errors: string[] = [],
    entries: TaskImportEntry[] = [],
    duplicates: number[] = [],
    seen = new Set(existing);
  let count = 0;
  const add = (row: unknown, line: number) => {
    count++;
    const error = (msg: string) => errors.push('第 ' + line + ' 行 · ' + msg);
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      error('需要任务记录');
      return;
    }
    const r = row as Record<string, unknown>,
      value = r.text ?? r.title;
    const text = typeof value === 'string' ? value.trim() : '';
    if (
      !text ||
      text.length > 500 ||
      /[\r\n\x00-\x08\x0b\x0c\x0e-\x1f]/.test(String(value)) ||
      /(?:^|\s)(?:📅|⏫|🔼|🔽|#(?:项目|project)\/)|<!-- mynode-repeat:/u.test(text)
    )
      error('请输入 1–500 字单行任务，属性单独填写');
    const dueDate = r.dueDate === '' ? null : (r.dueDate ?? null);
    if (dueDate !== null && (typeof dueDate !== 'string' || !isTaskDate(dueDate))) error('日期无效');
    if(r.completedDate!=null&&(typeof r.completedDate!=='string'||!isTaskDate(r.completedDate)))error('完成日期无效');
    const project = r.project === '' ? null : (r.project ?? null);
    if (project !== null && (typeof project !== 'string' || !/^[\p{L}\p{N}_/-]{1,80}$/u.test(project)))
      error('项目格式无效');
    const priority =
      r.priority === '高'
        ? 'high'
        : r.priority === '中'
          ? 'medium'
          : r.priority === '低'
            ? 'low'
            : r.priority === ''
              ? null
              : (r.priority ?? null);
    if (priority !== null && !['high', 'medium', 'low'].some((p) => p === priority)) error('优先级无效');
    if (
      ![undefined, null, false, true, 'true', 'false', '', '已完成', '未完成'].some((p) => p === r.completed)
    )
      error('完成状态无效');
    if (seen.has(text)) duplicates.push(line);
    seen.add(text);
    entries.push({
      text,
      dueDate,
      project,
      priority,
      ...(r.completedDate?{completedDate:r.completedDate}:{}),
      completed: r.completed === true || r.completed === 'true' || r.completed === '已完成',
    } as TaskImportEntry);
  };
  if (src.length > 2 * 1024 ** 2) throw Error('导入内容超过 2 MiB');
  if (/^\s*[\[{]/.test(src)) {
    const data = JSON.parse(src);
    const tasks = Array.isArray(data) ? data : data?.tasks;
    if (!Array.isArray(tasks)) throw Error('需要 JSON 任务数组');
    tasks.forEach((row: unknown, i: number) => add(row, i + 1));
  } else if (/^\s*"?(?:text|title|任务|内容)"?\s*,/i.test(src)) {
    const rows = parse(src.replace(/\r\n?/g, '\n'), {
      bom: true,
      info: true,
      skip_empty_lines: true,
      relax_column_count: true,
    }) as unknown as { record: string[]; info: { lines: number } }[];
    const columns = rows.shift()?.record ?? [];
    for (const { record, info } of rows) {
      const line = info.lines - (record.join('').match(/\r\n|\n|\r/g)?.length ?? 0);
      if (record.length !== columns.length || columns.length > 6)
        errors.push('第 ' + line + ' 行 · 列数不一致');
      const [text, dueDate, priority, project, completed] = record;
      add({ text, dueDate, priority, project, completed }, line);
    }
  } else {
    const md = /^\s*[-*+] \[/m.test(src);
    src.split(/\r\n|\n|\r/).forEach((line, index) => {
      if (!line.trim()) return;
      if (md) add(extractTasks(line.trim())[0], index + 1);
      else add({ text: line.trim().replace(/^[-*]\s+/, '') }, index + 1);
    });
  }
  if (count > 500) errors.push('单次最多 500 条任务');
  if (!count) errors.push('没有可导入的任务');
  return { entries, errors, duplicates, count };
}
export function quickFields(draft: TaskDraft) {
  const date = draft.text.match(/(?:^|\s)(\d{4}-\d{2}-\d{2})(?=\s|$)/)?.[1];
  const project = draft.text.match(/(?:^|\s)#(?:项目\/)?([\p{L}\p{N}_/-]{1,80})(?=\s|$)/u);
  const level = draft.text.match(/(?:^|\s)(!高|!中|!低|⏫|🔼|🔽)(?=\s|$)/u);
  const dueDate = date && isTaskDate(date) ? date : undefined;
  if (!dueDate && !project && !level) return null;
  const priority: TaskDraft['priority'] = level
    ? ['!高', '⏫'].includes(level[1])
      ? 'high'
      : ['!中', '🔼'].includes(level[1])
        ? 'medium'
        : 'low'
    : draft.priority;
  let text = draft.text;
  for (const t of [dueDate, project?.[0], level?.[0]]) if (t) text = text.replace(t, ' ');
  return {
    ...draft,
    text: text.replace(/\s+/g, ' ').trim(),
    priority,
    project: project?.[1] ?? draft.project,
    dueDate: dueDate ?? draft.dueDate,
  };
}
