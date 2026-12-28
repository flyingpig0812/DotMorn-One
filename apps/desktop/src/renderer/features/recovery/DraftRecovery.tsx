import { formatBytes } from '../../../shared/format.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useState } from 'react';
import { ArrowLeft, Check, Copy, FileClock, RefreshCw, Trash2, X } from 'lucide-react';
import {
  saveReason,
  type DraftAction,
  type DraftInfo,
  type DraftList,
  type DraftPreview,
  type DraftRow,
} from '../../../shared/drafts.ts';
import { HistoryDiff } from './HistoryDiff.tsx';

const labels = {
  ready: '可恢复',
  changed: '原文件已变化',
  missing: '找不到原文件',
  trash: '原文件在回收站',
  same: '与原文件一致',
  unreadable: '原文件无法读取',
  cleanup: '已写入，草稿待清理',
  review: '结果待核对',
};
const states = { done: '已完成', failed: '失败', cleanup: '待清理', skipped: '未处理', review: '待核对' };
const size = (n: number) => formatBytes(n, 'draft');
const when = (time: number) => new Date(time).toLocaleString('zh-CN', { hour12: false });

export function DraftRecovery({
  root,
  data,
  busy,
  apply,
  refresh,
  close,
}: {
  root: string;
  data: DraftList;
  busy: boolean;
  apply: (items: DraftInfo[], action: DraftAction | 'load', revision?: string) => Promise<DraftRow[]>;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const [selection, select] = useState<string[]>([]);
  const [view, compare] = useState<{ info: DraftInfo; preview: DraftPreview }>();
  const [confirm, ask] = useState<'restore' | 'discard' | 'reset'>();
  const [pending, wait] = useState(false),
    [error, fail] = useState(''),
    [result, report] = useState('');
  const [rows, showRows] = useState<DraftRow[]>([]);
  const [search, find] = useState(''),
    [status, filter] = useState('');
  const visible = data.items.filter(
    (i) =>
      (!status || i.state === status) &&
      (i.path + ' ' + (i.target ?? '')).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const items = view ? [view.info] : visible.filter((i) => selection.includes(i.documentId));
  const canCopy = items.length > 0 && items.every((i) => !i.target);
  const canClean = items.length > 0 && items.every((i) => i.state === 'cleanup');
  const retryable = rows.filter((r) => r.status === 'failed' || r.status === 'skipped').map((r) => r.id);
  const retry = items.some((i) => retryable.includes(i.documentId));
  const locked = busy || pending;
  const canRestore =
    items.length > 0 &&
    items.every((i) => i.state === 'ready') &&
    new Set(items.map((i) => i.path.toLowerCase())).size === items.length;
  const reset = () => {
    ask(undefined);
    fail('');
    report('');
    showRows([]);
  };
  function back() {
    if (locked) return;
    if (confirm) {
      ask(undefined);
      return;
    }
    if (view) {
      compare(undefined);
      reset();
      return;
    }
    close();
  }
  async function inspect(info: DraftInfo) {
    reset();
    wait(true);
    try {
      compare({ info, preview: await hostPlatform.history.readDraft(root, info) });
    } catch (e) {
      fail(saveReason(e));
      await refresh();
    } finally {
      wait(false);
    }
  }
  async function resolve(action: DraftAction | 'load') {
    if (!items.length || locked) return;
    reset();
    wait(true);
    try {
      const batch = await apply(items, action, view?.preview.disk?.revision);
      if (action === 'load') return;
      const done = batch.filter((r) => r.status === 'done');
      if (batch.length !== done.length || batch.length > 1) showRows(batch);
      if (batch.length === done.length)
        report(
          action === 'copy'
            ? '已另存副本　' + done.map((row) => row.target).join('、')
            : action === 'reset'
              ? '已保留为待处理草稿，磁盘文件未修改。'
              : (action === 'restore' ? '已恢复 ' : action === 'cleanup' ? '已清理 ' : '已放弃 ') +
                done.length +
                ' 条草稿',
        );
      compare(undefined);
      select([]);
      find('');
      filter('');
    } catch (e) {
      fail(saveReason(e));
      compare(undefined);
      select([]);
      await refresh();
    } finally {
      wait(false);
    }
  }
  const disk = view?.preview.disk;
  const draft = view?.preview.draft;
  const cleanButton = (
    <button className="button primary" disabled={locked} onClick={() => void resolve('cleanup')}>
      核对并清理
    </button>
  );
  return (
    <div className="modal-layer">
      <section
        className="modal draft-recovery"
        role="dialog"
        aria-label="草稿恢复"
        aria-modal="true"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') back();
        }}
      >
        <header>
          <FileClock size={19} />
          <strong>草稿恢复</strong>
          <span>
            {data.items.length} 条待处理
            {data.usage && (
              <>
                　·　本库共 {data.usage.count} 条，{size(data.usage.bytes)}
                {data.usage.latest > 0 && <>　·　最近更新 {when(data.usage.latest)}</>}
              </>
            )}
          </span>
          {!view && (
            <button
              className="icon-button"
              disabled={locked}
              aria-label="刷新草稿"
              onClick={async () => {
                wait(true);
                reset();
                select([]);
                try {
                  await refresh();
                } finally {
                  wait(false);
                }
              }}
            >
              <RefreshCw size={15} />
            </button>
          )}
          <button className="icon-button" aria-label="关闭草稿恢复" disabled={locked} autoFocus onClick={close}>
            <X size={17} />
          </button>
        </header>
        {data.notice && <div role="alert">{data.notice}</div>}
        {data.damaged > 0 && <div role="alert">另有 {data.damaged} 份草稿无法读取，已保留原始文件。</div>}
        {error && <div role="alert">{error}</div>}
        {result && <div role="status">{result}</div>}
        {rows.length > 0 && (
          <div className="recovery-report" role="status" aria-label="逐条处理结果">
            {rows.map((row) => (
              <div key={row.id} className={'outcome-' + row.status}>
                <strong>{states[row.status]}</strong>
                <span>
                  {row.path}
                  {row.target !== row.path ? ' → ' + row.target : ''}
                  {row.reason && <small>{row.reason}</small>}
                </span>
              </div>
            ))}
            {retryable.length > 0 && (
              <button
                className="button"
                disabled={locked || !!confirm}
                onClick={() => {
                  find('');
                  filter('');
                  select(
                    data.items
                      .filter((i) => !i.target && retryable.includes(i.documentId))
                      .map((i) => i.documentId),
                  );
                }}
              >
                选中失败和未处理项
              </button>
            )}
          </div>
        )}
        {view && draft ? (
          <>
            <div className="draft-back">
              <button className="button" disabled={locked} onClick={back}>
                <ArrowLeft size={14} />
                返回列表
              </button>
              <strong title={draft.path}>{draft.path}</strong>
              <small>{when(draft.updatedAt)}</small>
            </div>
            <div className="draft-help">
              {draft.receipt
                ? '写入目标　' + draft.receipt.target + '　·　核对磁盘内容后再处理草稿。'
                : draft.trash
                  ? '原文件已移入回收站，可单独另存副本。'
                  : !disk
                    ? '无法读取原文件，仅可另存副本。'
                    : disk.text === draft.content
                      ? '内容一致，可返回列表放弃重复草稿。'
                      : (disk.revision !== draft.baseRevision ? '原文件已变化。' : '') +
                        '载入只会打开编辑器，确认后请按 Ctrl+S 保存。'}
            </div>
            <div className="draft-scroll">
              <HistoryDiff
                data={{ after: disk?.text ?? '', before: draft.content, changed: disk?.text !== draft.content }}
                left={draft.receipt ? '写入目标' : '当前文件'}
                right="未保存草稿"
              />
            </div>
          </>
        ) : (
          <>
            <div className="draft-filter">
              <input
                type="search"
                className="field"
                placeholder="搜索路径"
                aria-label="搜索草稿路径"
                disabled={locked || !!confirm}
                value={search}
                onChange={(e) => {
                  find(e.target.value);
                  select([]);
                }}
              />
              <select
                className="field"
                aria-label="草稿状态"
                disabled={locked || !!confirm}
                value={status}
                onChange={(e) => {
                  filter(e.target.value);
                  select([]);
                }}
              >
                <option value="">全部状态</option>
                {Object.entries(labels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {visible.length > 0 && (
              <label className="draft-all">
                <input
                  type="checkbox"
                  checked={items.length === visible.length}
                  disabled={locked || !!confirm}
                  onChange={(e) => select(e.target.checked ? visible.map((i) => i.documentId) : [])}
                />
                全选
                <small>已选 {items.length} 条</small>
              </label>
            )}
            <div className="draft-scroll">
              {data.items.length === 0 && <div className="draft-empty">当前笔记库没有待处理的草稿</div>}
              {data.items.length > 0 && !visible.length && <div className="draft-empty">没有匹配的草稿</div>}
              {visible.map((i) => (
                <div className="draft-row" key={i.documentId}>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={i.path}
                      checked={selection.includes(i.documentId)}
                      disabled={locked || !!confirm}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...selection, i.documentId]
                            : selection.filter((k) => k !== i.documentId),
                        )
                      }
                    />
                    <span>
                      <strong title={i.path}>{i.path}</strong>
                      <small>
                        {when(i.updatedAt)}　·　{size(i.bytes)}
                        {i.target && '　→ ' + i.target}
                      </small>
                    </span>
                  </label>
                  <small className={i.state === 'ready' || i.state === 'same' ? '' : 'draft-changed'}>
                    {labels[i.state]}
                  </small>
                  <button className="button" disabled={locked || !!confirm} onClick={() => void inspect(i)}>
                    比较
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        <footer>
          {confirm ? (
            <>
              <span>
                {confirm === 'restore'
                  ? '将写入 ' + items.length + ' 个原文件，写入前会再次核对版本。'
                  : confirm === 'reset'
                    ? '已核对目标，解除写入记录并保留草稿？原文件和副本均不会改变。'
                    : '永久放弃 ' + items.length + ' 条本地草稿？原文件不受影响。'}
              </span>
              <button className="button" onClick={() => ask(undefined)} disabled={locked}>
                取消
              </button>
              <button
                className={'button ' + (confirm === 'discard' ? 'draft-danger' : 'primary')}
                disabled={locked}
                onClick={() => void resolve(confirm)}
              >
                {confirm === 'restore' ? '确认恢复' : confirm === 'reset' ? '确认解除' : '确认放弃'}
              </button>
            </>
          ) : view && draft?.receipt ? (
            disk?.revision === draft.receipt.revision ? (
              cleanButton
            ) : (
              <button className="button" disabled={locked || view.preview.unreadable} onClick={() => ask('reset')}>
                已核对，保留草稿
              </button>
            )
          ) : view ? (
            <>
              <button className="button" disabled={locked} onClick={() => void resolve('copy')}>
                <Copy size={14} />
                另存副本
              </button>
              <button
                className="button primary"
                disabled={locked || !disk || !!draft?.trash || disk.text === draft?.content}
                onClick={() => void resolve('load')}
              >
                载入草稿
              </button>
            </>
          ) : (
            <>
              <button
                className="button draft-danger"
                disabled={!items.length || locked}
                onClick={() => ask('discard')}
              >
                <Trash2 size={14} />
                放弃所选
              </button>
              {canClean ? (
                cleanButton
              ) : (
                <>
                  <button className="button" disabled={!canCopy || locked} onClick={() => void resolve('copy')}>
                    <Copy size={14} />
                    另存副本
                  </button>
                  <button
                    className="button primary"
                    disabled={locked || !canRestore}
                    onClick={() => ask('restore')}
                    title="仅限原文件未变化，且每个文件只选一份草稿"
                  >
                    <Check size={14} />
                    {retry ? '重试恢复所选' : '恢复所选'}
                  </button>
                </>
              )}
            </>
          )}
        </footer>
      </section>
    </div>
  );
}
