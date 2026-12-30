import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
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
const when = (time: number) => new Date(time).toLocaleString(displayLocale(), { hour12: false });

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
            ? '已另存副本　' + done.map((row) => row.target).join(tr('common.listSeparator'))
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
      {tr('backup.reviewAndCleanUp')}
    </button>
  );
  return (
    <div className="modal-layer">
      <section
        className="modal draft-recovery"
        role="dialog"
        aria-label={tr('backup.draftRecovery')}
        aria-modal="true"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') back();
        }}
      >
        <header>
          <FileClock size={19} />
          <strong>{tr('backup.draftRecovery')}</strong>
          <span>
            {data.items.length} {tr('backup.pending')}
            {data.usage && (
              <>
                　{tr('backup.totalInVault')} {data.usage.count} {tr('backup.entries')} {size(data.usage.bytes)}
                {data.usage.latest > 0 && <>　{tr('backup.lastUpdated')} {when(data.usage.latest)}</>}
              </>
            )}
          </span>
          {!view && (
            <button
              className="icon-button"
              disabled={locked}
              aria-label={tr('backup.refreshDrafts')}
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
          <button className="icon-button" aria-label={tr('backup.closeDraftRecovery')} disabled={locked} autoFocus onClick={close}>
            <X size={17} />
          </button>
        </header>
        {data.notice && <div role="alert">{uiMessage(data.notice)}</div>}
        {data.damaged > 0 && <div role="alert">{tr('backup.another')} {data.damaged} {tr('backup.draftsCouldNotBeReadOriginalFiles')}</div>}
        {error && <div role="alert">{uiMessage(error)}</div>}
        {result && <div role="status">{uiMessage(result)}</div>}
        {rows.length > 0 && (
          <div className="recovery-report" role="status" aria-label={tr('backup.resultsByDraft')}>
            {rows.map((row) => (
              <div key={row.id} className={'outcome-' + row.status}>
                <strong>{uiLabel(states[row.status])}</strong>
                <span>
                  {row.path}
                  {row.target !== row.path ? ' → ' + row.target : ''}
                  {row.reason && <small>{uiMessage(row.reason)}</small>}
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
                {tr('backup.selectFailedAndPending')}
              </button>
            )}
          </div>
        )}
        {view && draft ? (
          <>
            <div className="draft-back">
              <button className="button" disabled={locked} onClick={back}>
                <ArrowLeft size={14} />
                {tr('backup.backToList')}
              </button>
              <strong title={draft.path}>{draft.path}</strong>
              <small>{when(draft.updatedAt)}</small>
            </div>
            <div className="draft-help">
              {draft.receipt
                ? tr('backup.writeTarget') + ' ' + draft.receipt.target + ' ' + tr('backup.checkDiskContentsBeforeProcessingDrafts')
                : draft.trash
                  ? tr('backup.originalMovedToTrashSaveASeparate')
                  : !disk
                    ? tr('backup.originalUnreadableOnlySaveACopyIs')
                    : disk.text === draft.content
                      ? tr('backup.identicalContentReturnToDiscardTheDuplicate')
                      : (disk.revision !== draft.baseRevision ? tr('backup.originalHasChanged') : '') +
                        tr('backup.loadingOpensTheEditorPressCtrlS')}
            </div>
            <div className="draft-scroll">
              <HistoryDiff
                data={{ after: disk?.text ?? '', before: draft.content, changed: disk?.text !== draft.content }}
                left={draft.receipt ? tr('backup.writeTarget') : tr('backup.currentFile')}
                right={tr('backup.unsavedDraft')}
              />
            </div>
          </>
        ) : (
          <>
            <div className="draft-filter">
              <input
                type="search"
                className="field"
                placeholder={tr('backup.searchPaths')}
                aria-label={tr('backup.searchDraftPaths')}
                disabled={locked || !!confirm}
                value={search}
                onChange={(e) => {
                  find(e.target.value);
                  select([]);
                }}
              />
              <select
                className="field"
                aria-label={tr('backup.draftStatus')}
                disabled={locked || !!confirm}
                value={status}
                onChange={(e) => {
                  filter(e.target.value);
                  select([]);
                }}
              >
                <option value="">{tr('backup.allStatuses')}</option>
                {Object.entries(labels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {uiLabel(label)}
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
                {tr('files.selectAll')}
                <small>{tr('database.selected')} {items.length} {tr('database.rows')}</small>
              </label>
            )}
            <div className="draft-scroll">
              {data.items.length === 0 && <div className="draft-empty">{tr('backup.noPendingDraftsInThisVault')}</div>}
              {data.items.length > 0 && !visible.length && <div className="draft-empty">{tr('backup.noMatchingDrafts')}</div>}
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
                    {uiLabel(labels[i.state])}
                  </small>
                  <button className="button" disabled={locked || !!confirm} onClick={() => void inspect(i)}>
                    {tr('backup.compare')}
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
                  ? tr('backup.aboutToWrite') + ' ' + items.length + ' ' + tr('backup.originalFilesVersionsWillBeCheckedAgain')
                  : confirm === 'reset'
                    ? tr('backup.targetVerifiedClearTheWriteRecordAnd')
                    : tr('backup.permanentlyDiscard') + ' ' + items.length + ' ' + tr('backup.localDraftsOriginalFilesAreUnaffected')}
              </span>
              <button className="button" onClick={() => ask(undefined)} disabled={locked}>
                {tr('common.cancel')}
              </button>
              <button
                className={'button ' + (confirm === 'discard' ? 'draft-danger' : 'primary')}
                disabled={locked}
                onClick={() => void resolve(confirm)}
              >
                {confirm === 'restore' ? tr('backup.confirmRestore') : confirm === 'reset' ? tr('backup.confirmRemoval') : tr('backup.confirmDiscard')}
              </button>
            </>
          ) : view && draft?.receipt ? (
            disk?.revision === draft.receipt.revision ? (
              cleanButton
            ) : (
              <button className="button" disabled={locked || view.preview.unreadable} onClick={() => ask('reset')}>
                {tr('backup.verifiedKeepDraft')}
              </button>
            )
          ) : view ? (
            <>
              <button className="button" disabled={locked} onClick={() => void resolve('copy')}>
                <Copy size={14} />
                {tr('editor.saveACopy')}
              </button>
              <button
                className="button primary"
                disabled={locked || !disk || !!draft?.trash || disk.text === draft?.content}
                onClick={() => void resolve('load')}
              >
                {tr('backup.loadDraft')}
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
                {tr('backup.discardSelected')}
              </button>
              {canClean ? (
                cleanButton
              ) : (
                <>
                  <button className="button" disabled={!canCopy || locked} onClick={() => void resolve('copy')}>
                    <Copy size={14} />
                    {tr('editor.saveACopy')}
                  </button>
                  <button
                    className="button primary"
                    disabled={locked || !canRestore}
                    onClick={() => ask('restore')}
                    title={tr('backup.onlyUnchangedOriginalsOneDraftPerFile')}
                  >
                    <Check size={14} />
                    {retry ? tr('backup.retrySelected') : tr('backup.restoreSelected')}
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
