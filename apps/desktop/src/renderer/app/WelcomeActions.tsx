import {
  ArrowUpRight,
  FilePlus2,
  FolderOpen,
  LibraryBig,
  GitBranch,
  FolderPlus,
  Search,
  TableProperties,
} from 'lucide-react';
import type { WorkspaceStateModel } from '../features/workspace/useWorkspaceState.ts';
import type { DraftStateModel } from '../features/editor/useDraftState.ts';
import type { FileActionsModel } from '../features/files/useFileActions.ts';
import type { WorkspaceModel } from '../features/workspace/useWorkspace.ts';
import type { WorkspaceDerivedModel } from '../features/workspace/useWorkspaceDerived.ts';
import type { LibraryUiModel } from '../features/workspace/useLibraryUi.ts';
import type { KnowledgeStateModel } from '../features/knowledge/useKnowledgeState.ts';

type Props = {
  session: {
    workspaceStatePort: WorkspaceStateModel;
    draftStatePort: DraftStateModel;
    libraryUiPort: LibraryUiModel;
    knowledgeStatePort: KnowledgeStateModel;
  };
  actions: { fileActionsPort: FileActionsModel; workspacePort: WorkspaceModel };
  documents: { workspaceDerivedPort: WorkspaceDerivedModel };
};
export function WelcomeActions({ session, actions, documents }: Props) {
  const { workspaceStatePort, draftStatePort, libraryUiPort, knowledgeStatePort } = session;
  const { fileActionsPort, workspacePort } = actions;
  const { workspaceDerivedPort } = documents;
  const { workspace } = workspaceStatePort;
  const { busy } = draftStatePort;
  const { showCreate } = fileActionsPort;
  const { chooseVault } = workspacePort;
  const { notes } = workspaceDerivedPort;
  const { newLibrary, cloneURL, nameLibrary, remoteStart, selectRemote, setCloneURL } = libraryUiPort;
  const { setSearchTag } = knowledgeStatePort;
  return (
    <>
      <div className="welcome-mark">
        <img src="./dotmorn-one.svg" alt="DotMorn One" />
      </div>
      <h1>{workspace ? '新标签页' : '打开你的笔记库'}</h1>
      {!workspace && (
        <p className="brand-line">
          DotMorn One · 连接知识，付诸行动。<small>笔记保存在你选择的本地文件夹。</small>
        </p>
      )}
      <div className="welcome-actions">
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => (workspace ? showCreate('new') : chooseVault())}
        >
          {workspace ? <FilePlus2 size={17} /> : <FolderOpen size={17} />}
          {workspace ? (notes.length ? '新建笔记' : '新建第一篇笔记') : '选择文件夹'}
          {workspace ? <kbd>Ctrl+N</kbd> : <ArrowUpRight size={15} />}
        </button>
        {!workspace && !newLibrary && cloneURL === undefined && (
          <>
            <button
              className="button"
              disabled={busy}
              onClick={() => nameLibrary({ name: '我的笔记', sample: false })}
            >
              <FolderPlus size={16} />
              创建笔记库
            </button>
            <button
              className="button"
              disabled={busy}
              onClick={() => nameLibrary({ name: 'DotMorn One 示例', sample: true })}
            >
              <LibraryBig size={16} />
              创建示例笔记库
            </button>
            <button
              className="button"
              disabled={busy}
              aria-expanded={remoteStart}
              onClick={() => selectRemote(!remoteStart)}
            >
              <FolderOpen size={16} />
              从远程打开
            </button>
            {remoteStart && (
              <>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => chooseVault(undefined, undefined, undefined, true)}
                >
                  选择本地目录并设置同步
                </button>
                <small>WebDAV / S3 建议选择空文件夹，连接后先预览。</small>
                <button className="button" disabled={busy} onClick={() => setCloneURL('')}>
                  <GitBranch size={16} />从 Git 仓库克隆
                </button>
              </>
            )}
          </>
        )}
        {!workspace && cloneURL !== undefined && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && cloneURL.trim()) {
                chooseVault(undefined, cloneURL.trim());
                setCloneURL('');
              }
            }}
          >
            <input
              type="password"
              autoComplete="off"
              className="field"
              aria-label="克隆仓库地址"
              placeholder="SSH 或 HTTPS 仓库地址"
              autoFocus
              value={cloneURL}
              onChange={(e) => setCloneURL(e.target.value)}
            />
            <small>使用本机 Git 认证，地址中请勿填写凭据。</small>
            <button type="submit" className="button" disabled={busy || !cloneURL.trim()}>
              <GitBranch size={16} />
              克隆到空目录
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => setCloneURL(undefined)}>
              取消
            </button>
          </form>
        )}
        {!workspace && newLibrary && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              chooseVault(undefined, undefined, newLibrary);
            }}
          >
            <input
              className="field"
              aria-label="新笔记库名称"
              autoFocus
              maxLength={100}
              value={newLibrary.name}
              onChange={(e) => nameLibrary({ ...newLibrary, name: e.target.value })}
            />
            <button className="button" type="submit" disabled={busy || !newLibrary.name.trim()}>
              <FolderPlus size={16} />
              选择位置并创建{newLibrary.sample ? '示例库' : '笔记库'}
            </button>
            <button className="button" type="button" disabled={busy} onClick={() => nameLibrary(undefined)}>
              取消
            </button>
          </form>
        )}
        {workspace && (
          <button type="button" className="button" disabled={busy} onClick={() => setSearchTag('')}>
            <Search size={16} />
            打开笔记<kbd>Ctrl+O</kbd>
          </button>
        )}
        {workspace && (
          <button type="button" className="button" disabled={busy} onClick={() => showCreate('canvas')}>
            新建白板
          </button>
        )}
        {workspace && (
          <button type="button" className="button" disabled={busy} onClick={() => showCreate('base')}>
            <TableProperties size={16} />
            新建数据库
          </button>
        )}
      </div>
    </>
  );
}
