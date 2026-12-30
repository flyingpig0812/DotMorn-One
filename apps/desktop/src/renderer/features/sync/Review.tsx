import { tr, uiLabel } from '../../../i18n/index.ts';
import { formatBytes } from '../../../shared/format.ts';
import { useState } from 'react';
import { isInboxPath } from '../../../shared/contracts.ts';
import { actions, type Comparison, type Decision, type Plan, type SyncRequest } from '../../../shared/sync.ts';
import type { VaultSync } from './use-vault-sync.tsx';

const bytes = (n: number) => formatBytes(n, 'default');
export function Review({
  plan: p,
  sync,
  conflicts,
  run,
}: {
  plan: Plan;
  sync: VaultSync;
  conflicts: boolean;
  run: (kind: SyncRequest['kind'], other?: Partial<SyncRequest>) => ReturnType<VaultSync['request']>;
}) {
  const [decisions, decide] = useState<NonNullable<SyncRequest['decisions']>>({}),
    [view, show] = useState<{ path: string; data: Comparison }>();
  const [deletes, allow] = useState(false),
    [danger, confirmRisk] = useState(false),
    [visible, more] = useState(80),
    [needle, find] = useState('');
  const busy = sync.state.busy,
    issues = p.changes.filter((c) => c.kind === 'conflict');
  const hasDelete =
    !!p.deletes ||
    issues.some(
      (c) =>
        (!c.local && decisions[c.path]?.choice === 'local') ||
        (!c.remote && decisions[c.path]?.choice === 'remote'),
    );
  const all = p.changes.filter(
    (c) => (!conflicts || c.kind === 'conflict') && c.path.toLowerCase().includes(needle.toLowerCase()),
  );
  const high = p.danger || (hasDelete && issues.some((c) => !c.local || !c.remote));
  const unresolved = issues.filter((c) => !decisions[c.path]).length;
  function choice(name: string, choice: Decision, text?: string) {
    decide((old) => ({ ...old, [name]: { choice, text } }));
    allow(false);
    confirmRisk(false);
  }
  return (
    <div aria-label={tr('sync.previewChanges')}>
      <h3>
        {p.first ? tr('sync.firstSyncPreview') : tr('sync.previewChanges')} · {p.changes.length} {tr('editor.items')}
      </h3>
      <p>
        {Object.entries(actions)
          .map(([key, label]) => label + ' ' + p.changes.filter((i) => i.kind === key).length)
          .join('　')}
        　{tr('sync.unchanged')} {p.unchanged}　{tr('background.excluded')} {p.ignored}
      </p>
      {!!p.oversize?.length && (
        <details>
          <summary>{tr('sync.over128MibSkipped')} {p.oversize.length} {tr('files.attachments2')}</summary>
          {p.oversize.join(tr('common.listSeparator'))}
        </details>
      )}
      {high && (
        <p className="risk">{p.empty ? tr('sync.oneFolderIsEmpty') : tr('sync.includesBulkDeletionsOrDeletionConflicts')} {tr('sync.checkFoldersAndBackupsFirst')}</p>
      )}
      {p.changes.length > 8 && (
        <input
          aria-label={tr('sync.filterChanges')}
          value={needle}
          onChange={(e) => find(e.target.value)}
          placeholder={tr('sync.filterByPath')}
        />
      )}
      {conflicts && !issues.length && <p>{tr('sync.noConflictsInThisPreview')}</p>}
      <div className="sync-list">
        {all.slice(0, visible).map((item) => {
          const name = item.path,
            conflict = item.kind === 'conflict',
            value = decisions[name],
            data = view?.path === name ? view.data : undefined;
          return (
            <div className="sync-item" key={name}>
              <strong>{uiLabel(actions[item.kind])}</strong>
              <span>{name}</span>
              <small>{bytes(item.size)}</small>
              {item.renamed && <p>{tr('sync.possiblyRenamedTo')} {item.renamed}</p>}
              {conflict && (
                <>
                  <div className="sync-buttons">
                    <button
                      className="button"
                      disabled={busy}
                      onClick={async () => {
                        if (data) {
                          show(undefined);
                          return;
                        }
                        const r = await run('compare', { id: p.id, path: name });
                        if (r.comparison) show({ path: name, data: r.comparison });
                      }}
                    >
                      {data ? tr('sync.hideComparison') : tr('sync.compare')}
                    </button>
                    <button
                      className="button"
                      aria-pressed={value?.choice === 'local'}
                      onClick={() => choice(name, 'local')}
                    >
                      {item.local ? tr('sync.keepLocal') : tr('sync.deleteRemote')}
                    </button>
                    <button
                      className="button"
                      aria-pressed={value?.choice === 'remote'}
                      onClick={() => choice(name, 'remote')}
                    >
                      {item.remote ? tr('sync.keepRemote') : tr('sync.deleteLocal')}
                    </button>
                    {item.local && item.remote && !isInboxPath(name) && (
                      <button
                        className="button"
                        aria-pressed={value?.choice === 'both'}
                        onClick={() => choice(name, 'both')}
                      >
                        {tr('sync.keepBoth2')}
                      </button>
                    )}
                    {data?.text && (
                      <button
                        className="button"
                        aria-pressed={value?.choice === 'merge'}
                        onClick={() => choice(name, 'merge', value?.text ?? data.local ?? data.remote)}
                      >
                        {tr('sync.mergeManually')}
                      </button>
                    )}
                  </div>
                  {data && (
                    <>
                      {data.base !== undefined && (
                        <details>
                          <summary>{tr('sync.lastCommonVersion')}</summary>
                          <pre>{data.base}</pre>
                        </details>
                      )}
                      <div className="sides">
                        {(['local', 'remote'] as const).map((side) => (
                          <div key={side}>
                            <small>{side === 'local' ? tr('sync.local') : tr('sync.remote')}</small>
                            {data[side] === undefined ? (
                              tr('sync.missingOrUnsupportedPreview')
                            ) : data.image ? (
                              <img src={data[side]} alt={side} />
                            ) : (
                              <pre>{data[side]}</pre>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                  {value?.choice === 'merge' && (
                    <textarea
                      rows={6}
                      aria-label={tr('sync.mergeResult')}
                      value={value.text}
                      onChange={(e) => choice(name, 'merge', e.target.value)}
                    />
                  )}
                </>
              )}
            </div>
          );
        })}
        {all.length > visible && (
          <button className="button" onClick={() => more(visible + 80)}>
            {tr('sync.showMore')}
          </button>
        )}
      </div>
      {hasDelete && (
        <label>
          {tr('sync.iReviewedAndAllowTheseDeletions')}
          <input type="checkbox" checked={deletes} onChange={(e) => allow(e.target.checked)} />
        </label>
      )}
      {high && (
        <label>
          {tr('sync.iVerifiedTheDestinationAndBackupsContinue')}
          <input type="checkbox" checked={danger} onChange={(e) => confirmRisk(e.target.checked)} />
        </label>
      )}
      <div className="sync-buttons">
        <button
          className="button primary"
          disabled={busy || !!unresolved || (hasDelete && !deletes) || (high && !danger) || conflicts}
          onClick={() => void run('apply', { id: p.id, decisions, approveDeletes: deletes, approveRisk: danger })}
        >
          {tr('sync.confirmAllChanges')}
        </button>
        <small>
          {unresolved
            ? tr('sync.remaining') + ' ' + unresolved + ' ' + tr('sync.conflicts')
            : conflicts
              ? tr('sync.returnToConfigurationPreviewToReviewThe')
              : tr('sync.appliesToAllPreviewItems')}
        </small>
      </div>
    </div>
  );
}
