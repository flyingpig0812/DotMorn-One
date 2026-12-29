import { tr } from '../../i18n/index.ts';
import { loadFeature as lazy } from '../lib/lazy-load.ts';
import { Suspense } from 'react';
import { X } from 'lucide-react';
import type { Workbench } from './useWorkbench.ts';
const GitConflictPanel = lazy(() =>
  import('../features/sync/GitConflictPanel.tsx').then((module) => ({ default: module.GitConflictPanel })),
);
const GitHistoryPanel = lazy(() =>
  import('../features/sync/GitHistoryPanel.tsx').then((module) => ({ default: module.GitHistoryPanel })),
);
export function GitDialogs({ session, routes, actions }: Pick<Workbench, 'session' | 'routes' | 'actions'>) {
  const { gitStatePort, draftStatePort } = session;
  const { navigationPort } = routes;
  const { layoutPort, gitActionsPort } = actions;
  const { open } = navigationPort;
  const {
    gitHistory,
    historyVersion,
    setGitHistory,
    setHistoryVersion,
    gitDiff,
    setGitDiff,
    gitConflict,
    setGitConflict,
  } = gitStatePort;
  const { busy, closePrompt, message, setMessage } = draftStatePort;
  const { compared, inConflict, changed } = layoutPort;
  const { compareGitHistory, loadGitHistory, resolveGitConflict } = gitActionsPort;
  return (
    <>
      {gitHistory && (
        <Suspense fallback={null}>
          <GitHistoryPanel
            file={gitHistory.file}
            history={gitHistory.history}
            version={historyVersion}
            busy={busy}
            error={closePrompt ? '' : message}
            blocked={
              (compared ? compared.conflict : inConflict)
                ? '请先处理磁盘上的外部修改。'
                : (compared ? compared.text !== compared.baseline.text : changed)
                  ? '当前笔记有未保存修改，请先处理草稿。'
                  : ''
            }
            compare={compareGitHistory}
            load={loadGitHistory}
            close={() => {
              setMessage('');
              setGitHistory(null);
              setHistoryVersion(null);
            }}
          />
        </Suspense>
      )}
      {gitDiff && (
        <div className="modal-layer">
          <section
            className="modal search-modal diff-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="diff-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape') setGitDiff(null);
            }}
          >
            <div className="search-heading">
              <h2 id="diff-title">{tr('common.gitDiff')}</h2>
              <button
                type="button"
                autoFocus
                className="icon-button"
                aria-label={tr('common.closeDiff')}
                onClick={() => setGitDiff(null)}
              >
                <X size={17} />
              </button>
            </div>
            <p>{gitDiff.path}</p>
            <pre>{gitDiff.text}</pre>
            {/\.(md|canvas)$/i.test(gitDiff.path) && (
              <button
                className="button"
                onClick={() => {
                  setGitDiff(null);
                  void open(gitDiff.path);
                }}
              >
                {tr('common.openFile')}
              </button>
            )}
          </section>
        </div>
      )}
      {gitConflict && (
        <Suspense fallback={null}>
          <GitConflictPanel
            conflict={gitConflict}
            busy={busy}
            error={message}
            close={() => {
              if (!busy) {
                setGitConflict(null);
                setMessage('');
              }
            }}
            resolve={resolveGitConflict}
          />
        </Suspense>
      )}
    </>
  );
}
