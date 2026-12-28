import type { TaskItem } from '../../../shared/contracts.ts';
function csvCell(value: string) {
  return /[",\r\n]/u.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

export function serializeTasks(results: readonly TaskItem[], format: 'markdown' | 'csv' | 'json') {
  let text = '';
  let mime = 'text/plain;charset=utf-8';
  let ext = 'md';
  if (format === 'json') {
    text = JSON.stringify(
      results.map((t) => ({
        text: t.text,
        completed: t.completed,
        dueDate: t.dueDate,
        priority: t.priority,
        project: t.project,
        path: t.path,
      })),
      null,
      2,
    );
    mime = 'application/json;charset=utf-8';
    ext = 'json';
  } else if (format === 'csv') {
    const header = '内容,截止日期,优先级,项目,已完成,来源';
    const rows = results.map((t) =>
      [t.text, t.dueDate ?? '', t.priority ?? '', t.project ?? '', t.completed ? 'true' : 'false', t.path]
        .map(csvCell)
        .join(','),
    );
    text = '\uFEFF' + [header, ...rows].join('\r\n');
    mime = 'text/csv;charset=utf-8';
    ext = 'csv';
  } else {
    text =
      results
        .map((t) => {
          const meta = [
            t.dueDate ? '📅 ' + t.dueDate : '',
            t.priority === 'high' ? '⏫' : t.priority === 'medium' ? '🔼' : t.priority === 'low' ? '🔽' : '',
            t.project ? '#项目/' + t.project : '',
          ]
            .filter(Boolean)
            .join(' ');
          return `- [${t.completed ? 'x' : ' '}] ${t.text}${meta ? ' ' + meta : ''}`;
        })
        .join('\n') + '\n';
  }
  return { text, mime, ext };
}
