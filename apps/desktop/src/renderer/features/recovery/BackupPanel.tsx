import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiMessage } from '../../../i18n/index.ts';
import { formatBytes } from '../../../shared/format.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useState } from 'react';
import { HistoryDiff } from './HistoryDiff.tsx';
import { Archive, X } from 'lucide-react';
import { retentionOptions } from '../../../shared/history.ts';
import type { BackupAction, BackupInfo, Compare } from '../../../shared/history.ts';
const size = (n: number) => formatBytes(n, 'backup');
export function BackupPanel({
  root,
  close,
  draft,
  refresh,
  filterPath = '',
  git,
}: {
  filterPath?: string;
  git?: () => void;
  root: string;
  close: () => void;
  draft: (path: string, text: string) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const [info, load] = useState<BackupInfo>(),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  const [id, pick] = useState(''),
    [file, select] = useState(''),
    [query, filter] = useState(filterPath);
  const [diff, compare] = useState<Compare[]>();
  const [preview, previewRetention] = useState<BackupInfo>();
  const record = info?.list.find((r) => r.id === id);
  async function act(input: BackupAction) {
    if (busy) return;
    wait(true);
    say('');
    try {
      const r = await hostPlatform.history.backups(root, input);
      if (input.kind === 'preview-retention') {
        previewRetention(r.info);
        return;
      }
      if (input.kind === 'retention') say('已保存保留设置，未删除任何历史。');
      previewRetention(undefined);
      load(r.info);
      compare(r.comparison);
      if (r.restored) {
        say('已恢复 ' + r.restored.join('、'));
        await refresh();
      }
      if (input.kind === 'backup') say('备份已完成。');
    } catch (e) {
      say(String(e));
      compare(undefined);
      if (input.kind === 'restore') await refresh();
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void act({ kind: 'list' });
  }, [root]);
  function restore(kind: 'copy' | 'restore') {
    if (!diff) return;
    if (
      kind === 'restore' &&
      !confirm(tr('backup.restoreInPlaceBasedOnComparison') + ' ' + diff.length + ' ' + tr('backup.filesCurrentVersionsWillBePreservedFirst'))
    )
      return;
    void act({
      kind,
      id,
      paths: diff.map((c) => c.path),
      check: Object.fromEntries(diff.map((c) => [c.path, c.revision])),
    });
  }
  const stamp = (v: number) => (v ? new Date(v).toLocaleString(displayLocale()) : '暂无');
  return (
    <div className="modal-layer">
      <section
        className="modal prefs history-panel"
        role="dialog"
        aria-modal="true"
        aria-label={tr('backup.localHistoryBackup')}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) close();
        }}
      >
        <header>
          <Archive size={17} />
          <strong>{tr('backup.localHistoryBackup')}</strong>
          {git && (
            <button className="button" onClick={git}>
              {tr('backup.gitHistory')}
            </button>
          )}
          {!filterPath && (
            <button className="button" disabled={busy} onClick={close}>
              {tr('backup.backToSettings')}
            </button>
          )}
          <button className="icon-button" disabled={busy} aria-label={tr('backup.closeHistory')} onClick={close}>
            <X size={16} />
          </button>
        </header>
        {info && (
          <>
            <div className="inline-fields">
              <button className="button" disabled={busy} onClick={() => act({ kind: 'choose' })}>
                {tr('backup.chooseBackupFolder')}
              </button>
              <span title={info.directory} className="workspace-name">
                {info.directory || tr('backup.notSet')}
              </span>
              <label>
                {tr('backup.automaticBackup')}
                <input
                  type="checkbox"
                  checked={info.auto}
                  disabled={busy || !info.directory}
                  onChange={(e) => act({ kind: 'preferences', auto: e.target.checked, days: info.days })}
                />
              </label>
              <select
                className="field"
                aria-label={tr('backup.backupFrequency')}
                disabled={busy}
                value={info.days}
                onChange={(e) => act({ kind: 'preferences', auto: info.auto, days: +e.target.value })}
              >
                {[1, 3, 7].map((d) => (
                  <option key={d} value={d}>
                    {tr('backup.every')} {d} {tr('backup.days')}
                  </option>
                ))}
              </select>
              <button
                className="button primary"
                disabled={busy || !info.directory}
                onClick={() => act({ kind: 'backup' })}
              >
                {tr('backup.backUpNow')}
              </button>
            </div>
            <small>
              {tr('backup.lastSuccessfulBackup')} {stamp(info.last)}　{tr('backup.recorded')} {info.list.length} {tr('backup.batchesAfterDeduplication')} {size(info.usage)}
              　{tr('backup.theLatestFullBackupIsAlwaysKept')}
            </small>
            <div className="inline-fields retention">
              <label>
                {tr('backup.historyRetention')}　
                <select
                  className="field"
                  aria-label={tr('backup.retentionPeriod')}
                  value={preview?.retention ?? info.retention}
                  disabled={busy}
                  onChange={(e) =>
                    +e.target.value === info.retention
                      ? previewRetention(undefined)
                      : act({ kind: 'preview-retention', days: +e.target.value })
                  }
                >
                  {retentionOptions.map((n) => (
                    <option key={n} value={n}>
                      {n ? n + ' ' + tr('backup.days') : tr('backup.keepForever')}
                    </option>
                  ))}
                </select>
              </label>
              {preview ? (
                <>
                  <span role="status">
                    {preview.offline
                      ? tr('backup.someEntriesCouldNotBeReadEstimate')
                      : tr('backup.expiring') + ' ' + preview.expired.length + ' ' + tr('backup.batchesManualCleanupCanFree') + ' ' + size(preview.reclaim)}
                  </span>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => act({ kind: 'retention', days: preview.retention })}
                  >
                    {tr('backup.applyRetention')}
                  </button>
                  <button className="button" disabled={busy} onClick={() => previewRetention(undefined)}>
                    {tr('backup.cancelChanges')}
                  </button>
                </>
              ) : (
                <small>{tr('backup.onlyMarksExpiredEntriesCleanupRequiresConfirmation')}</small>
              )}
            </div>
            {!!preview?.expired.length && (
              <div className="retention-list">
                {preview.list
                  .filter((r) => preview.expired.includes(r.id))
                  .map((r) => (
                    <div key={r.id}>
                      {stamp(r.time)}　{uiMessage(r.reason)} · {r.files.length} {tr('background.files')}
                    </div>
                  ))}
              </div>
            )}
            {(info.failure || info.offline) && (
              <small className="modal-error">{info.failure || info.offline}</small>
            )}
            <div className="inline-fields">
              <input
                className="field"
                placeholder={tr('backup.filterRecordsByPath')}
                value={query}
                onChange={(e) => filter(e.target.value)}
              />
              <button
                className="button"
                disabled={busy || !!preview || !info.expired.length || !!info.offline}
                onClick={() => {
                  if (
                    confirm(
                      tr('backup.clearThese') + ' ' +
                        info.expired.length +
                        ' ' + tr('backup.historyBatchesToFreeAbout') + ' ' +
                        size(info.reclaim) +
                        '？\n' +
                        info.list
                          .filter((i) => info.expired.includes(i.id))
                          .map((i) => stamp(i.time) + ' ' + i.reason)
                          .join('\n'),
                    )
                  )
                    void act({ kind: 'clear', ids: info.expired });
                }}
              >
                {tr('backup.viewExpired')}{info.expired.length}）
              </button>
              <button className="button" disabled={busy} onClick={() => act({ kind: 'list' })}>
                {tr('backup.refresh')}
              </button>
            </div>
            <div className="history-grid">
              <div>
                {info.list
                  .filter((r) => !query || r.files.some((t) => t.path.includes(query)))
                  .map((r) => (
                    <button
                      disabled={busy}
                      className="knowledge-row"
                      key={r.id}
                      aria-pressed={r.id === id}
                      onClick={() => {
                        pick(r.id);
                        select('');
                        compare(undefined);
                        say('');
                      }}
                    >
                      <span>
                        {uiMessage(r.reason)} · {r.files.length}
                      </span>
                      <small>{stamp(r.time)}</small>
                    </button>
                  ))}
              </div>
              <div>
                {record ? (
                  <>
                    <button
                      className="button"
                      disabled={busy || !record.files.length}
                      onClick={() => {
                        select('');
                        void act({ kind: 'compare', id, paths: record.files.map((f) => f.path) });
                      }}
                    >
                      {tr('backup.compareBatch')}
                    </button>
                    {record.files
                      .filter((t) => !query || t.path.includes(query))
                      .map((t) => (
                        <button
                          key={t.path}
                          className="knowledge-row"
                          title={t.path}
                          aria-pressed={file === t.path}
                          disabled={busy}
                          onClick={() => {
                            select(t.path);
                            void act({ kind: 'compare', id, paths: [t.path] });
                          }}
                        >
                          {t.path}
                        </button>
                      ))}
                    <details>
                      <summary>{tr('background.excluded')} {record.excluded.length} {tr('editor.items')}</summary>
                      {record.excluded.join('、')}
                    </details>
                  </>
                ) : (
                  <p>{tr('backup.selectADateAndChangeBatch')}</p>
                )}
              </div>
              <div>
                {diff?.map((d) => (
                  <div key={d.path}>
                    <strong>
                      {d.path} · {d.changed ? tr('backup.changed') : tr('backup.identical')} · {size(d.bytes)}
                    </strong>
                    <HistoryDiff key={id + '-' + d.path + '-' + d.revision} data={d} />
                  </div>
                ))}
              </div>
            </div>
            {diff && (
              <div className="modal-actions">
                <button className="button" disabled={busy} onClick={() => restore('restore')}>
                  {tr('backup.restoreInPlace')}
                </button>
                {file && /\.md$/i.test(file) && diff[0]?.after != null && (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={async () => {
                      try {
                        await draft(file, diff[0].after!);
                        close();
                      } catch (e) {
                        say(String(e));
                      }
                    }}
                  >
                    {tr('backup.loadDraft')}
                  </button>
                )}
                <button className="button primary" disabled={busy} onClick={() => restore('copy')}>
                  {tr('backup.restoreAsCopy')}
                </button>
              </div>
            )}
          </>
        )}
        {(busy || message) && (
          <p role="status" className="history-message">
            {busy ? tr('editor.working') : uiMessage(message)}
          </p>
        )}
      </section>
    </div>
  );
}
