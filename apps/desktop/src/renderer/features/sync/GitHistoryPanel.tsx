import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiMessage } from '../../../i18n/index.ts';
import { History, X } from 'lucide-react';
import type { GitHistory, GitHistoryVersion } from '../../../shared/workbench.ts';

export function GitHistoryPanel({
  file,
  history,
  version,
  busy,
  blocked,
  error,
  compare,
  load,
  close,
}: {
  file: string;
  history: GitHistory;
  version: GitHistoryVersion | null;
  busy: boolean;
  blocked: string;
  error: string;
  compare: (commit: string) => void;
  load: () => void;
  close: () => void;
}) {
  const identical = !!version && version.text === version.current.text;
  return (
    <div className="modal-layer">
      <section
        className="modal git-history-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-history-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            close();
          }
        }}
      >
        <div className="search-heading">
          <h2 id="git-history-title">
            <History size={18} />
            {tr('editor.versionHistory')}
          </h2>
          <button
            className="icon-button"
            type="button"
            aria-label={tr('sync.closeVersionHistory')}
            onClick={close}
            disabled={busy}
            autoFocus
          >
            <X size={17} />
          </button>
        </div>
        <p className="file-action-path">{file}</p>
        {error && (
          <p className="modal-error" role="alert">
            {uiMessage(error)}
          </p>
        )}
        {history.entries.length ? (
          <div className="git-history-body">
            <nav className="git-history-list" aria-label={tr('sync.commits')}>
              {history.entries.map((entry) => (
                <button
                  type="button"
                  key={entry.commit}
                  className="knowledge-row"
                  aria-pressed={version?.entry.commit === entry.commit}
                  disabled={busy}
                  onClick={() => compare(entry.commit)}
                >
                  <span>{entry.subject || tr('sync.noCommitMessage')}</span>
                  <small>
                    <code>{entry.commit.slice(0, 8)}</code>
                    <time dateTime={entry.date}>{new Date(entry.date).toLocaleString(displayLocale())}</time>
                  </small>
                </button>
              ))}
              {history.truncated && <p className="side-empty">{tr('sync.showingTheLatest100FileChanges')}</p>}
            </nav>
            <div className="git-history-detail">
              {!version ? (
                <p className="side-empty">{busy ? tr('sync.loadingHistory') : tr('sync.selectACommitToCompareText')}</p>
              ) : (
                <>
                  {version.entry.path !== file && (
                    <p className="file-action-path">{tr('sync.pathAtCommit')} {version.entry.path}</p>
                  )}
                  <div className="git-history-compare">
                    <section aria-label={tr('editor.history')}>
                      <h3>
                        {tr('editor.history')} <code>{version.entry.commit.slice(0, 8)}</code>
                      </h3>
                      <pre tabIndex={0} aria-label={tr('sync.historicalContent')}>
                        {version.text}
                      </pre>
                    </section>
                    <section aria-label={tr('sync.currentVersionOnDisk')}>
                      <h3>{tr('sync.diskVersion')}</h3>
                      <pre tabIndex={0} aria-label={tr('sync.currentContent')}>
                        {version.current.text}
                      </pre>
                    </section>
                  </div>
                  {identical && <p className="side-empty">{tr('sync.currentContentMatchesThisVersion')}</p>}
                </>
              )}
            </div>
          </div>
        ) : (
          <p>{tr('sync.noReadableCommitsForThisNoteOn')}</p>
        )}
        {blocked && (
          <p className="side-empty" role="status">
            {uiMessage(blocked)}
          </p>
        )}
        {version && (
          <div className="modal-actions">
            <button className="button" type="button" disabled={busy} onClick={() => compare(version.entry.commit)}>
              {tr('sync.compareAgain')}
            </button>
            <button
              className="button primary"
              type="button"
              disabled={busy || !!blocked || identical}
              onClick={load}
            >
              {tr('sync.loadAsDraft')}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
