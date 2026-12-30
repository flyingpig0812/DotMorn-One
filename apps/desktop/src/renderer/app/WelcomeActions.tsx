import { tr } from '../../i18n/index.ts';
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
      <h1>{workspace ? tr('common.newTab') : tr('common.openYourVault')}</h1>
      {!workspace && (
        <p className="brand-line">
          {tr('common.dotmornOneConnectKnowledgeWithAction')}<small>{tr('common.yourNotesStayInALocalFolder')}</small>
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
          {workspace ? (notes.length ? tr('navigation.newNote') : tr('common.createYourFirstNote')) : tr('common.chooseFolder')}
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
              {tr('common.createVault')}
            </button>
            <button
              className="button"
              disabled={busy}
              onClick={() => nameLibrary({ name: 'DotMorn One 示例', sample: true })}
            >
              <LibraryBig size={16} />
              {tr('common.createSampleVault')}
            </button>
            <button
              className="button"
              disabled={busy}
              aria-expanded={remoteStart}
              onClick={() => selectRemote(!remoteStart)}
            >
              <FolderOpen size={16} />
              {tr('common.openRemoteVault')}
            </button>
            {remoteStart && (
              <>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => chooseVault(undefined, undefined, undefined, true)}
                >
                  {tr('common.selectALocalFolderAndConfigureSync')}
                </button>
                <small>{tr('common.forWebdavOrS3ChooseAnEmpty')}</small>
                <button className="button" disabled={busy} onClick={() => setCloneURL('')}>
                  <GitBranch size={16} />{tr('common.cloneAGitRepository')}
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
              aria-label={tr('common.repositoryUrl')}
              placeholder={tr('common.sshOrHttpsUrl')}
              autoFocus
              value={cloneURL}
              onChange={(e) => setCloneURL(e.target.value)}
            />
            <small>{tr('common.useLocalGitAuthenticationKeepCredentialsOut')}</small>
            <button type="submit" className="button" disabled={busy || !cloneURL.trim()}>
              <GitBranch size={16} />
              {tr('common.cloneToAnEmptyFolder')}
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => setCloneURL(undefined)}>
              {tr('common.cancel')}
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
              aria-label={tr('common.newVaultName')}
              autoFocus
              maxLength={100}
              value={newLibrary.name}
              onChange={(e) => nameLibrary({ ...newLibrary, name: e.target.value })}
            />
            <button className="button" type="submit" disabled={busy || !newLibrary.name.trim()}>
              <FolderPlus size={16} />
              {tr('common.chooseLocationAndCreate')} {newLibrary.sample ? tr('common.sampleVault') : tr('common.vault')}
            </button>
            <button className="button" type="button" disabled={busy} onClick={() => nameLibrary(undefined)}>
              {tr('common.cancel')}
            </button>
          </form>
        )}
        {workspace && (
          <button type="button" className="button" disabled={busy} onClick={() => setSearchTag('')}>
            <Search size={16} />
            {tr('common.openNote')}<kbd>Ctrl+O</kbd>
          </button>
        )}
        {workspace && (
          <button type="button" className="button" disabled={busy} onClick={() => showCreate('canvas')}>
            {tr('common.newCanvas')}
          </button>
        )}
        {workspace && (
          <button type="button" className="button" disabled={busy} onClick={() => showCreate('base')}>
            <TableProperties size={16} />
            {tr('common.newBase')}
          </button>
        )}
      </div>
    </>
  );
}
