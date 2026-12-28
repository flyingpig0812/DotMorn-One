import {platform as hostPlatform} from '../../../platform/index.ts';
import { useEffect, useMemo, useState } from 'react';
import type { GraphData } from '../../../shared/workbench.ts';
import type { Catalog, ReplaceRequest, ReplaceResult } from '../../../shared/library.ts';
import { useLocal } from '../../lib/local.ts';
export default function Review({
  root,
  open,
  links,
  invoke,
  busy,
}: {
  root: string;
  open: (path: string) => void;
  links: () => void;
  busy: boolean;
  invoke: (request: ReplaceRequest, done: (r: ReplaceResult) => void, fail: (m: string) => void) => void;
}) {
  const [graph, show] = useState<GraphData>(),
    [catalog, rows] = useState<Catalog>(),
    [mode, tab] = useState('完全孤立'),
    [hide, toggle] = useState(true);
  const [query, find] = useState(''),
    [value, to] = useState(''),
    [data, load] = useState<ReplaceResult>(),
    [last, restore] = useState<ReplaceResult>(),
    [err, say] = useState(''),
    [picked, select] = useState<string[]>([]);
  const [enabled, enable] = useLocal('allow-batch:' + root, false);
  useEffect(() => {
    let alive = true;
    Promise.all([hostPlatform.knowledge.graph(), hostPlatform.knowledge.catalog(root, true)])
      .then(([g, c]) => {
        if (alive) {
          show(g);
          rows(c);
        }
      })
      .catch((e) => say(e.message));
    return () => {
      alive = false;
    };
  }, [root]);
  const candidates = useMemo(() => {
    if (!graph || !catalog) return [];
    const ins = new Set(graph.links.map((e) => e.to)),
      outs = new Set(graph.links.map((e) => e.from));
    const titles = new Map<string, string[]>(),
      copies = new Map(catalog.files.map((f) => [f.path, f.same]));
    for (const n of graph.notes) {
      const k = n.title.toLowerCase();
      if (!titles.has(k)) titles.set(k, []);
      titles.get(k)!.push(n.path);
    }
    return graph.notes.flatMap((n) => {
      if (hide && /^(Daily|Templates)\//i.test(n.path)) return [];
      const same = mode === '同标题' ? titles.get(n.title.toLowerCase()) : copies.get(n.path);
      const ok =
        mode === '无入链'
          ? !ins.has(n.path)
          : mode === '无出链'
            ? !outs.has(n.path)
            : mode === '完全孤立'
              ? !ins.has(n.path) && !outs.has(n.path)
              : same && same.length > 1;
      return ok ? [{ ...n, same }] : [];
    });
  }, [graph, catalog, mode, hide]);
  const [diff, compare] = useState<string>();
  async function details(a: string, b: string) {
    const [x, y] = await Promise.all([hostPlatform.vault.read(a), hostPlatform.vault.read(b)]);
    if (!x || !y) throw Error('文件已变化');
    const left = x.text.split(/\r?\n/),
      right = y.text.split(/\r?\n/),
      out = [];
    for (let i = 0; i < Math.max(left.length, right.length) && out.length < 50; i++)
      if (left[i] !== right[i]) out.push(i + 1 + '　− ' + (left[i] ?? '') + '\n　　+ ' + (right[i] ?? ''));
    compare(a + ' ↔ ' + b + '\n' + (out.join('\n') || '文本逐行一致，原始字节以内容分组为准'));
  }
  function reset() {
    load(undefined);
    select([]);
    say('');
  }
  function submit(action: ReplaceRequest) {
    reset();
    invoke(
      action,
      (r) => {
        if (action.kind === 'last' || action.kind === 'undo') restore(r);
        else load(r);
        if (action.kind === 'apply') {
          restore(r.reason ? undefined : r);
          say(
            '写入 ' +
              r.done.length +
              ' / ' +
              r.rows.length +
              ' 个文件。' +
              (r.reason ? '已停止，失败位置 ' + r.reason : '可从本地历史比较或恢复。'),
          );
        }
        if (action.kind === 'undo') say('已恢复，后续修改未覆盖。');
      },
      say,
    );
  }
  return (
    <section className="dt-page">
      <h2>知识库整理</h2>
      <div className="dt-row">
        {['完全孤立', '无入链', '无出链', '内容相同', '同标题', '全库替换'].map((m) => (
          <button
            key={m}
            aria-pressed={mode === m}
            onClick={() => {
              tab(m);
              reset();
              compare(undefined);
            }}
          >
            {m}
          </button>
        ))}
        <button onClick={links}>链接检查</button>
      </div>
      {mode === '全库替换' ? (
        <>
          <p className="dt-note">
            仅匹配普通笔记的单行正文，区分大小写。跳过模板、代码、属性、链接、收件箱、待恢复草稿及其他窗格的文档。每批最多
            100 个文件。
          </p>
          <div className="dt-row">
            <input
              className="dt-input"
              aria-label="全库查找"
              placeholder="查找文字"
              value={query}
              onChange={(e) => {
                reset();
                find(e.target.value);
              }}
            />
            <input
              className="dt-input"
              aria-label="全库替换为"
              placeholder="替换成"
              value={value}
              onChange={(e) => {
                reset();
                to(e.target.value);
              }}
            />
            <button
              disabled={busy || !query.trim() || query === value}
              onClick={() => submit({ kind: 'preview', query, value })}
            >
              预览变更
            </button>
            <button disabled={busy} onClick={() => submit({ kind: 'last' })}>
              检查上次写入
            </button>
          </div>
          <label>
            <input type="checkbox" checked={enabled} onChange={(e) => enable(e.target.checked)} />
            允许本库在确认后批量写入
          </label>
          {last && (
            <p>
              上次匹配的写入 {last.done.length} 个文件，后续有变化 {last.skipped.length} 个。
              {last.skipped.join('、')}
              <button
                disabled={busy || !enabled || !last.done.length || !!last.skipped.length}
                onClick={() => {
                  if (
                    confirm(
                      '将以下文件恢复至替换前的快照，恢复前会再次核对修订并备份。\n' + last.done.join('\n'),
                    )
                  )
                    submit({ kind: 'undo' });
                }}
              >
                恢复上次替换
              </button>
            </p>
          )}
          {data && (
            <>
              <div className="dt-row">
                <strong>
                  {data.rows.length} 个文件 · {data.rows.reduce((n, x) => n + x.count, 0)} 处
                </strong>
                <button
                  disabled={busy || !enabled || !picked.length || !!data.history || picked.length > 100}
                  onClick={() => {
                    if (
                      confirm(
                        '将修改 ' +
                          picked.length +
                          ' 个文件。写入前创建历史快照，失败时停止。确认替换？\n' +
                          picked.join('\n'),
                      )
                    )
                      submit({
                        kind: 'apply',
                        query,
                        value,
                        selected: data.rows
                          .filter((x) => picked.includes(x.path))
                          .map(({ path, revision }) => ({ path, revision })),
                      });
                  }}
                >
                  写入所选 {picked.length} 项
                </button>
              </div>
              {!!data.skipped.length && (
                <details>
                  <summary>跳过 {data.skipped.length} 个文件</summary>
                  {data.skipped.join('、')}
                </details>
              )}
              {data.rows.map((r) => (
                <div key={r.path}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={!!data.history || busy}
                      checked={picked.includes(r.path)}
                      onChange={(e) =>
                        select(e.target.checked ? [...picked, r.path] : picked.filter((p) => p !== r.path))
                      }
                    />
                    {r.path} · {r.count} 处{' '}
                    {data.done.includes(r.path) ? '已完成' : data.history ? '待核对或未处理' : ''}
                  </label>
                  <pre>{r.preview.join('\n')}</pre>
                </div>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <label>
            <input type="checkbox" checked={hide} onChange={(e) => toggle(e.target.checked)} />
            排除日记与模板
          </label>
          <p className="dt-note">
            {catalog ? candidates.length + ' 篇候选 · 仅检查，不自动合并或删除' : '正在检查引用与重复内容…'}
          </p>
          {diff && <pre>{diff}</pre>}
          {candidates.map((n) => (
            <div key={n.path} className="dt-row">
              <button onClick={() => open(n.path)}>{n.path}</button>
              {n.same
                ?.filter((x) => x !== n.path)
                .slice(0, 3)
                .map((other) => (
                  <button
                    key={other}
                    onClick={() => void details(n.path, other).catch((e) => say(e.message))}
                  >
                    比较 {other}
                  </button>
                ))}
              <button
                onClick={() =>
                  void hostPlatform.shell.copyCode('[[' + n.path.slice(0, -3) + ']]').then(
                    () => say('已复制双链，可粘贴到目标笔记。'),
                    () => say('无法写入剪贴板'),
                  )
                }
              >
                复制双链
              </button>
            </div>
          ))}
        </>
      )}
      {err && <p role="status">{err}</p>}
    </section>
  );
}
