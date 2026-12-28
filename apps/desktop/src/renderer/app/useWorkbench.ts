import { type WorkbenchProps } from '../features/workspace/workbenchModel.ts';
import { useWorkspaceState } from '../features/workspace/useWorkspaceState.ts';
import { useLibraryUi } from '../features/workspace/useLibraryUi.ts';
import { useKnowledgeState } from '../features/knowledge/useKnowledgeState.ts';
import { useGitState } from '../features/sync/useGitState.ts';
import { useTaskState } from '../features/tasks/useTaskState.ts';
import { useTabState } from '../features/tabs/useTabState.ts';
import { useAppearanceState } from '../features/settings/useAppearanceState.ts';
import { useDraftState } from '../features/editor/useDraftState.ts';
import { useIndexRefresh } from '../features/background/useIndexRefresh.ts';
import { useDocumentSave } from '../features/editor/useDocumentSave.ts';
import { useDocumentTabs } from '../features/tabs/useDocumentTabs.ts';
import { useIndex } from '../features/background/useIndex.ts';
import { useWorkspaceDerived } from '../features/workspace/useWorkspaceDerived.ts';
import { useTaskNavigation } from '../features/tasks/useTaskNavigation.ts';
import { useNavigation } from '../features/workspace/useNavigation.ts';
import { useTabHistory } from '../features/tabs/useTabHistory.ts';
import { useInboxActions } from '../features/tasks/useInboxActions.ts';
import { useAppearance } from '../features/settings/useAppearance.ts';
import { useGitActions } from '../features/sync/useGitActions.ts';
import { useDraftRecovery } from '../features/recovery/useDraftRecovery.ts';
import { useWorkspace } from '../features/workspace/useWorkspace.ts';
import { useFileActions } from '../features/files/useFileActions.ts';
import { useNoteTools } from '../features/knowledge/useNoteTools.ts';
import { useLifecycle } from './useLifecycle.ts';
import { useAppShortcuts } from './useAppShortcuts.ts';
import { useNotifications } from '../features/workspace/useNotifications.ts';
import { useNoteLinks } from '../features/knowledge/useNoteLinks.ts';
import { useLayout } from '../features/workspace/useLayout.tsx';

/** 按依赖顺序协调会话、文档和导航，状态仍由各功能的 Hook 持有。 */
export function useWorkbench(props: WorkbenchProps) {
  const workspaceStatePort = useWorkspaceState();
  const libraryUiPort = useLibraryUi();
  const knowledgeStatePort = useKnowledgeState();
  const gitStatePort = useGitState();
  const taskStatePort = useTaskState();
  const tabStatePort = useTabState(taskStatePort);
  const appearanceStatePort = useAppearanceState(props);
  const draftStatePort = useDraftState(workspaceStatePort);
  const session = {
    workspaceStatePort,
    libraryUiPort,
    knowledgeStatePort,
    gitStatePort,
    taskStatePort,
    tabStatePort,
    appearanceStatePort,
    draftStatePort,
  };
  const indexRefreshPort = useIndexRefresh(session);
  const documentSavePort = useDocumentSave(session, indexRefreshPort);
  const documentTabsPort = useDocumentTabs(session, documentSavePort);
  const indexPort = useIndex(session, documentSavePort, documentTabsPort, indexRefreshPort);
  const workspaceDerivedPort = useWorkspaceDerived(session, documentSavePort);
  const documents = { indexRefreshPort, documentSavePort, documentTabsPort, indexPort, workspaceDerivedPort };
  const taskNavigationPort = useTaskNavigation(session, documents);
  const navigationPort = useNavigation(documents, session, taskNavigationPort);
  const tabHistoryPort = useTabHistory(session, documents, navigationPort);
  const routes = { taskNavigationPort, navigationPort, tabHistoryPort };
  const inboxActionsPort = useInboxActions(session, routes, documents);
  const appearancePort = useAppearance(session);
  const gitActionsPort = useGitActions(documents, session);
  const draftRecoveryPort = useDraftRecovery(session, documents);
  const workspacePort = useWorkspace(session, routes, documents, draftRecoveryPort);
  const fileActionsPort = useFileActions(documents, session, draftRecoveryPort, routes);
  const noteToolsPort = useNoteTools(documents, session, fileActionsPort);
  useLifecycle(session, workspacePort, documents);
  useAppShortcuts(documents, session, routes, fileActionsPort);
  const notificationsPort = useNotifications(session, routes, documents);
  const noteLinksPort = useNoteLinks(session, routes, documents);
  const layoutPort = useLayout(session, documents, routes, notificationsPort, fileActionsPort, noteToolsPort);
  const actions = {
    inboxActionsPort,
    appearancePort,
    gitActionsPort,
    draftRecoveryPort,
    workspacePort,
    fileActionsPort,
    noteToolsPort,
    notificationsPort,
    noteLinksPort,
    layoutPort,
  };
  return { session, documents, routes, actions };
}
export type Workbench = ReturnType<typeof useWorkbench>;
