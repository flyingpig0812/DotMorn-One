import { Copy, FilePlus2, FolderOpen, LibraryBig, FolderPlus, Trash2 } from 'lucide-react';
import { NewEntry, TreeOptions } from '../features/files/TreeTools.tsx';
import { AttachmentToggle } from '../features/files/TreeAttachments.tsx';
import { FileTree } from '../features/files/Files.tsx';
import { QuickAccessPanel, TagList } from '../features/knowledge/KnowledgePanels.tsx';
import type { LayoutModel } from '../features/workspace/useLayout.tsx';
import type { TaskStateModel } from '../features/tasks/useTaskState.ts';
import type { KnowledgeStateModel } from '../features/knowledge/useKnowledgeState.ts';
import type { DraftStateModel } from '../features/editor/useDraftState.ts';
import type { NavigationModel } from '../features/workspace/useNavigation.ts';
import type { DocumentTabsModel } from '../features/tabs/useDocumentTabs.ts';
import type { WorkspaceStateModel } from '../features/workspace/useWorkspaceState.ts';
import type { FileActionsModel } from '../features/files/useFileActions.ts';
import type { WorkspaceDerivedModel } from '../features/workspace/useWorkspaceDerived.ts';
import type { NotificationsModel } from '../features/workspace/useNotifications.ts';
import type { LibraryUiModel } from '../features/workspace/useLibraryUi.ts';
import type { WorkspaceModel } from '../features/workspace/useWorkspace.ts';

type Props = {
  actions: {
    layoutPort: LayoutModel;
    fileActionsPort: FileActionsModel;
    notificationsPort: NotificationsModel;
    workspacePort: WorkspaceModel;
  };
  session: {
    taskStatePort: TaskStateModel;
    knowledgeStatePort: KnowledgeStateModel;
    draftStatePort: DraftStateModel;
    workspaceStatePort: WorkspaceStateModel;
    libraryUiPort: LibraryUiModel;
  };
  routes: { navigationPort: NavigationModel };
  documents: { documentTabsPort: DocumentTabsModel; workspaceDerivedPort: WorkspaceDerivedModel };
};
export function AppSidebar({ actions, session, routes, documents }: Props) {
  const { layoutPort, fileActionsPort, notificationsPort, workspacePort } = actions;
  const { taskStatePort, knowledgeStatePort, draftStatePort, workspaceStatePort, libraryUiPort } = session;
  const { navigationPort } = routes;
  const { documentTabsPort, workspaceDerivedPort } = documents;
  const { taskMode, sidebar, resizeSidebar } = layoutPort;
  const { setTaskSidebarHost } = taskStatePort;
  const { leftView, shortcuts, setSearchTag } = knowledgeStatePort;
  const { draft, busy, setMessage, message } = draftStatePort;
  const { open, openResource } = navigationPort;
  const { toggleFavorite, updateShortcuts } = documentTabsPort;
  const { workspace, index } = workspaceStatePort;
  const { showCreate, showTrash, createNote, chooseFileAction, moveFile } = fileActionsPort;
  const { visible, templates } = workspaceDerivedPort;
  const { activeTab } = notificationsPort;
  const {
    createAs,
    createFolder,
    name,
    setName,
    template,
    setTemplate,
    setCreateAs,
    fileAction,
    recentMenu,
    libraryTemplates,
  } = libraryUiPort;
  const { chooseVault } = workspacePort;
  return (
    <>
      <nav className="sidebar" aria-label={taskMode ? '任务分类' : '笔记'} hidden={!sidebar}>
        {sidebar && resizeSidebar('left')}
        {taskMode && <div className="task-sidebar" ref={setTaskSidebarHost} />}
        <div className="note-browser" hidden={taskMode}>
          {leftView === 'shortcuts' ? (
            <QuickAccessPanel
              favorites={shortcuts.favorites}
              recent={shortcuts.recent}
              active={draft?.path}
              busy={busy}
              open={(path) => void open(path)}
              toggleFavorite={toggleFavorite}
            />
          ) : (
            <>
              <div className="side-heading">
                <span>{leftView === 'files' ? '笔记文件' : '标签筛选'}</span>
                {leftView === 'files' && (
                  <div className="file-heading-actions">
                    <button
                      type="button"
                      className="icon-button"
                      title="新建笔记"
                      aria-label="新建笔记"
                      disabled={!workspace || busy}
                      onClick={() => showCreate('new')}
                    >
                      <FilePlus2 size={17} />
                    </button>
                    <AttachmentToggle key={workspace?.root} root={workspace?.root} />
                    <button
                      type="button"
                      className="icon-button"
                      title="新建文件夹"
                      aria-label="新建文件夹"
                      disabled={!workspace || busy}
                      onClick={() => showCreate('folder')}
                    >
                      <FolderPlus size={17} />
                    </button>
                    {workspace && <TreeOptions root={workspace.root} entries={visible} begin={showCreate} />}
                    <button
                      type="button"
                      className="icon-button"
                      title="回收站"
                      aria-label="回收站"
                      disabled={!workspace || busy}
                      onClick={showTrash}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>
              {leftView === 'files' &&
                (workspace ? (
                  <FileTree
                    starMany={(paths) => {
                      updateShortcuts({ ...shortcuts, favorites: [...paths, ...shortcuts.favorites] });
                      setMessage('已收藏 ' + paths.length + ' 个文档');
                    }}
                    key={workspace.root}
                    root={workspace.root}
                    entries={visible}
                    begin={showCreate}
                    active={'path' in activeTab ? activeTab.path : draft?.path}
                    creating={
                      createAs && createAs !== 'copy' && createAs !== 'daily'
                        ? {
                            parent: createFolder,
                            node: (
                              <NewEntry
                                kind={createAs}
                                parent={createFolder}
                                name={name}
                                change={(v) => {
                                  setName(v);
                                  setMessage('');
                                }}
                                templates={templates.map((t) => t.path)}
                                template={template}
                                select={setTemplate}
                                error={message}
                                busy={busy}
                                cancel={() => {
                                  setCreateAs(null);
                                  setMessage('');
                                }}
                                submit={createNote}
                              />
                            ),
                          }
                        : undefined
                    }
                    action={fileAction}
                    choose={chooseFileAction}
                    move={moveFile}
                    busy={busy}
                    error={message}
                    open={(path) => {
                      openResource(path);
                    }}
                  />
                ) : (
                  <p className="side-empty">打开一个文件夹以浏览笔记。</p>
                ))}
              <TagList tags={index?.tags ?? []} choose={setSearchTag} />
              {leftView === 'tags' && !index?.tags.length && <p className="side-empty">暂无标签。</p>}
            </>
          )}
        </div>
        <div className="vault-bar">
          <div className="vault-label">
            <span className="brand-mark" aria-hidden="true">
              <LibraryBig size={14} />
            </span>
            <button
              className="workspace-name"
              title={workspace?.root}
              onClick={(e) => recentMenu({ x: e.clientX, y: e.clientY })}
            >
              {workspace?.name ?? '笔记库'}
            </button>
          </div>
          {workspace && (
            <button
              className="icon-button"
              title="模板管理"
              aria-label="模板管理"
              disabled={busy}
              onClick={() => libraryTemplates(true)}
            >
              <Copy size={16} />
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            disabled={busy}
            onClick={() => chooseVault()}
            title={workspace ? '切换笔记库' : '打开笔记库'}
            aria-label={workspace ? '切换笔记库' : '打开笔记库'}
          >
            <FolderOpen size={17} />
          </button>
        </div>
      </nav>
    </>
  );
}
