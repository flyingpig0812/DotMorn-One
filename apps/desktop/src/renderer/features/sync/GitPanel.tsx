import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { useState } from 'react';
import { ArrowDown, ArrowUp, GitBranch, RefreshCw } from 'lucide-react';
import type { GitAction, GitState } from '../../../shared/workbench.ts';

const conflictLabels = {
  content: '内容冲突',
  'rename-rename': '双方重命名',
  'rename-delete': '重命名与删除',
  'rename-modify': '重命名与修改',
  'modify-delete': '修改与删除',
  'add-add': '双方新增',
  ambiguous: '路径待核对',
};

export function GitPanel({
  root,
  clone,
  state,
  notice,
  busy,
  refresh,
  act,
  showDiff,
  openConflict,
}: {
  root: string;
  clone: (url: string) => void;
  state: GitState | null;
  notice: string;
  busy: boolean;
  refresh: () => void;
  act: (action: GitAction, value?: string) => void;
  showDiff: (file: string) => void;
  openConflict: (file: string) => void;
}) {
  const [url, edit] = useState('');
  const [message, setMessage] = useState('');
  return (
    <section className="git-panel" aria-label={tr('sync.gitSourceControl')}>
      <div className="side-heading">
        <GitBranch size={16} />
        <span>{tr('sync.gitSourceControl')}</span>
        <button
          className="icon-button"
          aria-label={tr('sync.refreshGitStatus')}
          title={tr('sync.refreshGitStatus')}
          onClick={refresh}
          disabled={busy}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      <small className="git-notice" style={{ overflowWrap: 'anywhere' }}>
        {root} · {state?.upstream || tr('sync.noUpstreamBranch')}
      </small>
      {state?.installed && (
        <details className="git-controls">
          <summary>{tr('sync.remotesCloning')}</summary>
          <p>{tr('sync.useLocalGitAuthenticationKeepCredentialsOut')}</p>
          <input
            type="password"
            autoComplete="off"
            aria-label={tr('sync.repositoryUrl')}
            placeholder={tr('common.sshOrHttpsUrl')}
            value={url}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            className="button"
            disabled={!url || busy}
            onClick={() => {
              clone(url);
              edit('');
            }}
          >
            {tr('common.cloneToAnEmptyFolder')}
          </button>
          {state.repository && !state.remote && (
            <button
              className="button"
              disabled={!url || busy}
              onClick={() => {
                act('connect', url);
                edit('');
              }}
            >
              {tr('sync.setOrigin')}
            </button>
          )}
        </details>
      )}
      {notice && (
        <p className="git-notice" role="status">
          {uiMessage(notice)}
        </p>
      )}
      {!state ? (
        <p className="side-empty">{tr('sync.waitingForRepositoryStatus')}</p>
      ) : !state.installed ? (
        <p className="side-empty">{tr('sync.installGitAndAddItToPath')}</p>
      ) : !state.repository ? (
        <div className="git-controls">
          <p>{tr('sync.openAStandaloneGitVaultOrInitialize')}</p>
          <button className="button" disabled={busy} onClick={() => act('initialize')}>
            {tr('sync.initializeRepository')}
          </button>
        </div>
      ) : (
        <>
          <div className="git-controls">
            <div className="git-branch" title={state.upstream}>
              <GitBranch size={14} />
              <strong>{state.branch}</strong>
              <span>
                ↑ {state.ahead} ↓ {state.behind}
              </span>
            </div>
            {!state.remote && <p>{tr('sync.noRemoteConfiguredAddAGitRemote')}</p>}
            <div className="git-actions">
              <button className="button" disabled={busy || !state.upstream} onClick={() => act('pull')}>
                <ArrowDown size={14} />
                {tr('sync.pull')}
              </button>
              <button className="button" disabled={busy || !state.remote} onClick={() => act('push')}>
                <ArrowUp size={14} />
                {tr('sync.push')}
              </button>
            </div>
            <input
              aria-label={tr('sync.gitCommitMessage')}
              placeholder={tr('sync.commitMessage')}
              maxLength={1000}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
            <button
              className="button primary"
              disabled={
                busy ||
                !message.trim() ||
                !!state.conflicts.length ||
                !state.changes.some((change) => change.staged !== '.')
              }
              onClick={() => act('commit', message)}
            >
              {tr('sync.commitStaged')}
            </button>
          </div>
          {!!state.conflicts.length && (
            <p className="git-notice">
              {tr('common.found')} {state.conflictGroups.length} {tr('sync.conflictGroupsCovering')} {state.conflicts.length} {tr('sync.paths')}
            </p>
          )}
          {!!state.conflictGroups.length && (
            <div className="git-conflict-groups" aria-label={tr('sync.gitConflictGroups')}>
              {state.conflictGroups.map((group) => (
                <div className="git-conflict-group" key={group.paths.join('\0')}>
                  <div>
                    <strong>{uiLabel(conflictLabels[group.kind])}</strong>
                    <small>{group.paths.join(' ↔ ')}</small>
                  </div>
                  {group.resolvable ? (
                    <button className="button" disabled={busy} onClick={() => openConflict(group.path)}>
                      {tr('sync.compareAndResolve')}
                    </button>
                  ) : (
                    <small className="git-conflict-manual">
                      {tr('sync.cannotPairPathsUniquelyInspectThePaths')}
                    </small>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="knowledge-heading">
            {tr('sync.changedFiles')} <small>{state.changes.length}</small>
          </div>
          {!state.changes.length && <p className="side-empty">{tr('sync.workingTreeClean')}</p>}
          <ul className="knowledge-list git-files">
            {state.changes.map((change) => (
              <li className="git-file" key={change.path}>
                <button
                  className="knowledge-row"
                  title={change.path}
                  onClick={() => showDiff(change.path)}
                  disabled={busy}
                >
                  <span>{change.path}</span>
                  <small>
                    {change.staged}
                    {change.worktree}
                  </small>
                </button>
                <div>
                  {change.worktree !== '.' && (
                    <button
                      className="icon-button"
                      disabled={busy}
                      title={state.conflicts.includes(change.path) ? tr('sync.stageConflictedFilesManually') : tr('sync.stage')}
                      aria-label={
                        (state.conflicts.includes(change.path) ? tr('sync.stageConflictedFilesManually') + ' ' : tr('sync.stage') + ' ') + change.path
                      }
                      onClick={() => act('stage', change.path)}
                    >
                      +
                    </button>
                  )}
                  {change.staged !== '.' && !state.conflicts.includes(change.path) && (
                    <button
                      className="icon-button"
                      disabled={busy}
                      title={tr('sync.unstage')}
                      aria-label={tr('sync.unstage') + ' ' + change.path}
                      onClick={() => act('unstage', change.path)}
                    >
                      −
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
