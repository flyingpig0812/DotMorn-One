import { tr } from '../../i18n/index.ts';
import { UpdateBar } from '../features/update/UpdateDialog.tsx';
import { Background } from '../features/background/Background.tsx';
import { SyncStatus } from '../features/sync/use-vault-sync.tsx';
import { pageStatus } from '../features/tabs/Panes.tsx';
import { SaveStatus } from '../features/editor/SaveStatus.tsx';

import type { Workbench } from './useWorkbench.ts';
export function AppStatus({ session, documents, actions }: Workbench) {
  const { taskMode, inConflict, focusedKey, status, wordCount } = actions.layoutPort;
  const { saveError, saveState } = session.draftStatePort;
  const { run, sync, save, auto, panes, focusedNote, independent } = documents.documentSavePort;
  const { workspace } = session.workspaceStatePort;
  const { setTaskStatsHost } = session.taskStatePort;
  const { statsText, reportText } = documents.workspaceDerivedPort;
  const { jobId } = documents.indexPort;
  return (
    <footer className="status">
      <UpdateBar />
      {jobId && <Background key={jobId} id={jobId} />}
      {taskMode ? (
        <div className="task-stats" ref={setTaskStatsHost} role="status" />
      ) : (
        <SaveStatus
          auto={auto}
          editor={focusedNote?.path.endsWith('.base') ? undefined : focusedKey}
          normal={independent ? pageStatus(independent) : status}
          error={independent ? independent.error : saveError}
          retry={
            independent
              ? independent.error && !independent.conflict
                ? () =>
                    void run(async () => {
                      await panes.save(panes.focusId, independent.path, false, true);
                    })
                : undefined
              : saveState === 'error' && !inConflict
                ? () =>
                    void run(async () => {
                      await save(false, false, true);
                    })
                : undefined
          }
        />
      )}
      {!taskMode && panes.layout.groups.some((g) => g.pages.some((p) => p.conflict || p.error)) && (
        <button
          className="locate-failed"
          title={tr('common.locateThePaneThatFailedToSave')}
          onClick={() => {
            const target = panes.current.current.groups.flatMap((g) => g.pages).find((p) => p.conflict || p.error);
            if (target) panes.locate(target.path);
          }}
        >
          {tr('common.locateProblemPane')}
        </button>
      )}
      {!taskMode && focusedNote && (
        <span>
          {focusedNote.path}
          <span className="status-separator">·</span>
          {wordCount !== null && (statsText === reportText ? wordCount + ' ' + tr('common.words') + ' ' : tr('common.counting') + ' ')}
          {focusedNote.text.length} {tr('common.characters')}
        </span>
      )}
      {workspace && <SyncStatus sync={sync} />}
    </footer>
  );
}
