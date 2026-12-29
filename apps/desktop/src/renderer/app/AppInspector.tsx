import { tr } from '../../i18n/index.ts';
import { loadFeature as lazy } from '../lib/lazy-load.ts';
import { Suspense } from 'react';
import { ListTree } from 'lucide-react';
import { goToLine } from '../features/editor/EditorEntry.tsx';
import { BacklinkList } from '../features/knowledge/KnowledgePanels.tsx';
import { isCanvas } from '../../shared/format.ts';
import type { LayoutModel } from '../features/workspace/useLayout.tsx';
import type { KnowledgeStateModel } from '../features/knowledge/useKnowledgeState.ts';
import type { DocumentSaveModel } from '../features/editor/useDocumentSave.ts';
import type { NoteLinksModel } from '../features/knowledge/useNoteLinks.ts';
import type { WorkspaceDerivedModel } from '../features/workspace/useWorkspaceDerived.ts';
import type { NavigationModel } from '../features/workspace/useNavigation.ts';
import type { NoteToolsModel } from '../features/knowledge/useNoteTools.ts';
import type { TabStateModel } from '../features/tabs/useTabState.ts';
import type { WorkspaceStateModel } from '../features/workspace/useWorkspaceState.ts';
import type { DraftStateModel } from '../features/editor/useDraftState.ts';
const Outgoing = lazy(() =>
  import('../features/workspace/LibraryExtras.tsx').then((m) => ({ default: m.Outgoing })),
);
const NoteOutline = lazy(() => import('../features/knowledge/NoteOutline.tsx'));
type Props = {
  actions: { layoutPort: LayoutModel; noteLinksPort: NoteLinksModel; noteToolsPort: NoteToolsModel };
  session: {
    knowledgeStatePort: KnowledgeStateModel;
    tabStatePort: TabStateModel;
    workspaceStatePort: WorkspaceStateModel;
    draftStatePort: DraftStateModel;
  };
  documents: { documentSavePort: DocumentSaveModel; workspaceDerivedPort: WorkspaceDerivedModel };
  routes: { navigationPort: NavigationModel };
};
export function AppInspector({ actions, session, documents, routes }: Props) {
  const { layoutPort, noteLinksPort, noteToolsPort } = actions;
  const { knowledgeStatePort, tabStatePort, workspaceStatePort, draftStatePort } = session;
  const { documentSavePort, workspaceDerivedPort } = documents;
  const { navigationPort } = routes;
  const { inspector, resizeSidebar } = layoutPort;
  const { rightView, setRightView, setLinkOptions, backlinks } = knowledgeStatePort;
  const { focusedNote, panes } = documentSavePort;
  const { jumpReference } = noteLinksPort;
  const { visible, notes, reportText } = workspaceDerivedPort;
  const { open } = navigationPort;
  const { openBrokenLinks } = noteToolsPort;
  const { mode } = tabStatePort;
  const { workspace } = workspaceStatePort;
  const { draft } = draftStatePort;
  return (
    <>
      <aside className="outline" aria-label={tr('common.noteOutline')} hidden={!inspector}>
        {inspector && resizeSidebar('right')}
        <div className="outline-scroll">
          <div className="inspector-tabs segmented">
            <button type="button" aria-pressed={rightView === 'outline'} onClick={() => setRightView('outline')}>
              <ListTree size={15} />
              {tr('common.outline')}
            </button>
            <button
              type="button"
              aria-pressed={rightView === 'backlinks'}
              onClick={() => setRightView('backlinks')}
            >
              {tr('common.backlinks')}
            </button>
            <button type="button" aria-pressed={rightView === 'out'} onClick={() => setRightView('out')}>
              {tr('common.outgoingLinks')}
            </button>
          </div>
          {rightView === 'out' && focusedNote ? (
            <Suspense fallback={null}>
              <Outgoing
                jump={jumpReference}
                entries={visible}
                path={focusedNote.path}
                text={focusedNote.text}
                notes={notes}
                open={open}
                choose={setLinkOptions}
                repair={openBrokenLinks}
              />
            </Suspense>
          ) : rightView === 'outline' ? (
            <>
              {focusedNote && !isCanvas(focusedNote.path) ? (
                inspector && (
                  <Suspense fallback={null}>
                    <NoteOutline
                      text={reportText}
                      jump={(item) => {
                        const editor = panes.editors.current.get(panes.focusId);
                        if (editor) goToLine(editor, item.line);
                        else if (mode === '阅读')
                          document.getElementById(item.id)?.scrollIntoView({ block: 'start' });
                        else if (workspace && draft)
                          panes.jump.request(workspace.root, '', String(draft.editorKey), draft.path, item.line);
                      }}
                    />
                  </Suspense>
                )
              ) : (
                <p className="side-empty">{tr('common.openANoteToSeeItsHeadings')}</p>
              )}
            </>
          ) : focusedNote && !isCanvas(focusedNote.path) ? (
            <BacklinkList
              links={backlinks}
              open={(link) => {
                void open(link.path, link.line);
              }}
            />
          ) : (
            <p className="side-empty">{tr('common.openANoteToSeeBacklinks')}</p>
          )}
        </div>
      </aside>
    </>
  );
}
