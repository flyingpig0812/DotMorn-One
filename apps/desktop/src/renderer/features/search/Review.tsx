import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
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
    compare(a + ' ↔ ' + b + '\n' + (out.join('\n') || tr('search.linesMatchRawBytesDetermineDuplicateGroups')));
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
      <h2>{tr('search.vaultMaintenance')}</h2>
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
            {uiLabel(m)}
          </button>
        ))}
        <button onClick={links}>{tr('search.checkLinks')}</button>
      </div>
      {mode === '全库替换' ? (
        <>
          <p className="dt-note">
            {tr('search.matchesSingleLinesInOrdinaryNotesCase')}
          </p>
          <div className="dt-row">
            <input
              className="dt-input"
              aria-label={tr('search.findInVault')}
              placeholder={tr('search.findText')}
              value={query}
              onChange={(e) => {
                reset();
                find(e.target.value);
              }}
            />
            <input
              className="dt-input"
              aria-label={tr('search.replaceAcrossVault')}
              placeholder={tr('search.replaceWith')}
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
              {tr('search.previewChanges')}
            </button>
            <button disabled={busy} onClick={() => submit({ kind: 'last' })}>
              {tr('search.checkLastWrite')}
            </button>
          </div>
          <label>
            <input type="checkbox" checked={enabled} onChange={(e) => enable(e.target.checked)} />
            {tr('search.allowConfirmedBulkEditsInThisVault')}
          </label>
          {last && (
            <p>
              {tr('search.lastMatchingOperation')} {last.done.length} {tr('search.filesSubsequentlyChanged')} {last.skipped.length} {tr('search.items')}
              {last.skipped.join(tr('common.listSeparator'))}
              <button
                disabled={busy || !enabled || !last.done.length || !!last.skipped.length}
                onClick={() => {
                  if (
                    confirm(tr('search.restoreTheFollowingFilesToTheirPrevious') + ' ' + last.done.join('\n'))
                  )
                    submit({ kind: 'undo' });
                }}
              >
                {tr('search.undoLastReplacement')}
              </button>
            </p>
          )}
          {data && (
            <>
              <div className="dt-row">
                <strong>
                  {data.rows.length} {tr('background.files2')} {data.rows.reduce((n, x) => n + x.count, 0)} {tr('editor.matches')}
                </strong>
                <button
                  disabled={busy || !enabled || !picked.length || !!data.history || picked.length > 100}
                  onClick={() => {
                    if (
                      confirm(
                        tr('search.changesWillAffect') + ' ' +
                          picked.length +
                          ' ' + tr('search.filesASnapshotWillBeCreatedFirst') + ' ' +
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
                  {tr('search.applySelected')} {picked.length} {tr('editor.items')}
                </button>
              </div>
              {!!data.skipped.length && (
                <details>
                  <summary>{tr('files.skip')} {data.skipped.length} {tr('background.files')}</summary>
                  {data.skipped.join(tr('common.listSeparator'))}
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
                    {r.path} · {r.count} {tr('editor.matches')}{' '}
                    {data.done.includes(r.path) ? tr('background.completed') : data.history ? tr('search.pendingReviewOrSkipped') : ''}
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
            {tr('search.excludeDailyNotesAndTemplates')}
          </label>
          <p className="dt-note">
            {catalog ? candidates.length + ' ' + tr('search.candidatesReviewOnlyNoAutomaticMergesOr') : tr('search.checkingLinksAndDuplicates')}
          </p>
          {diff && <pre>{diff}</pre>}
          {candidates.map((n) => (
            <div key={n.path} className="dt-row">
              <button onClick={() => open(n.path)}>{n.path}</button>
              {n.same
                ?.filter((x) => x !== n.path)
                .slice(0, 3)
                .map((other) => (
                  <button key={other} onClick={() => void details(n.path, other).catch((e) => say(e.message))}>
                    {tr('backup.compare')} {other}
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
                {tr('search.copyWikiLink')}
              </button>
            </div>
          ))}
        </>
      )}
      {err && <p role="status">{uiMessage(err)}</p>}
    </section>
  );
}
