import { platform as hostPlatform } from '../../platform/index.ts';
import { loadFeature as lazy } from '../lib/lazy-load.ts';
import { FileContextMenu } from '../features/files/FileContextMenu.tsx';
import { FileActions } from '../features/files/FileActions.tsx';
import type { Workbench } from './useWorkbench.ts';
const Templates = lazy(() =>
  import('../features/workspace/LibraryExtras.tsx').then((m) => ({ default: m.Templates })),
);
export function FileDialogs({
  session,
  routes,
  actions,
  documents,
}: Pick<Workbench, 'session' | 'routes' | 'actions' | 'documents'>) {
  const { knowledgeStatePort, workspaceStatePort, libraryUiPort, draftStatePort } = session;
  const { navigationPort } = routes;
  const { fileActionsPort, draftRecoveryPort } = actions;
  const { workspaceDerivedPort, documentSavePort, documentTabsPort } = documents;
  const { shortcuts } = knowledgeStatePort;
  const { workspace } = workspaceStatePort;
  const { fileAction, setFileAction, createAs, setCreateAs, name, setName, template, setTemplate } = libraryUiPort;
  const { open } = navigationPort;
  const { busy, message, setMessage } = draftStatePort;
  const { visible, templates } = workspaceDerivedPort;
  const {
    chooseFileAction,
    putInPane,
    showCreate,
    saveBeforeFileChange,
    moveFile,
    trashFile,
    addFolder,
    restoreFile,
    purgeFile,
    createNote,
  } = fileActionsPort;
  const { run } = documentSavePort;
  const { refreshFiles } = draftRecoveryPort;
  const { toggleFavorite } = documentTabsPort;
  return (
    <>
      {fileAction?.kind === 'menu' ? (
        <FileContextMenu
          key={fileAction.entry.path}
          action={fileAction}
          entries={visible}
          favorites={shortcuts.favorites}
          busy={busy}
          error={message}
          root={workspace!.root}
          choose={chooseFileAction}
          pane={putInPane}
          begin={showCreate}
          openTab={(path) => void open(path, undefined, undefined, true)}
          fileTool={(path, tool) =>
            void run(async () => {
              const root = workspace!.root;
              if (tool === 'duplicate' && !(await saveBeforeFileChange())) return;
              const copy = await hostPlatform.vault.fileTool(root, path, tool);
              setFileAction(null);
              if (copy) {
                await refreshFiles(root);
                setFileAction({ kind: 'rename', entry: { name: copy.split('/').at(-1)!, path: copy } });
              }
            })
          }
          toggleFavorite={toggleFavorite}
          move={moveFile}
          trash={trashFile}
        />
      ) : (
        fileAction &&
        fileAction.kind !== 'rename' && (
          <FileActions
            key={fileAction.kind}
            action={fileAction}
            busy={busy}
            error={message}
            close={() => chooseFileAction(null)}
            choose={chooseFileAction}
            createFolder={addFolder}
            move={moveFile}
            restore={restoreFile}
            purge={purgeFile}
          />
        )
      )}
      {(createAs === 'copy' || createAs === 'daily') && (
        <div className="modal-layer">
          <form
            className="modal"
            aria-modal="true"
            role="dialog"
            aria-labelledby="new-title"
            onSubmit={(event) => {
              event.preventDefault();
              createNote();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !busy) {
                setCreateAs(null);
                setMessage('');
              }
            }}
          >
            <h2 id="new-title">{createAs === 'copy' ? '另存为副本' : '创建今日笔记'}</h2>
            {createAs !== 'daily' && (
              <>
                <label htmlFor="note-name">笔记名称</label>
                <input
                  id="note-name"
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="输入名称"
                  maxLength={120}
                  disabled={busy}
                />
              </>
            )}
            {createAs === 'daily' && templates.length > 0 && (
              <select
                className="template-select"
                autoFocus={createAs === 'daily'}
                aria-label="笔记模板"
                value={template}
                onChange={(event) => setTemplate(event.target.value)}
                disabled={busy}
              >
                <option value="">空白笔记</option>
                {templates.map((choice) => (
                  <option key={choice.path} value={choice.path}>
                    {choice.path.slice('Templates/'.length)}
                  </option>
                ))}
              </select>
            )}
            {message && (
              <p className="modal-error" role="alert">
                {message}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => {
                  setCreateAs(null);
                  setMessage('');
                }}
              >
                取消
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={busy || (createAs !== 'daily' && !name.trim())}
              >
                创建
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
