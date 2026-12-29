import { tr } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { jump, type Stop, type Route } from '../../../shared/locations.ts';
import { useEffect, useMemo } from 'react';
import { readLocal, writeLocal } from '../../lib/local.ts';
import { attachmentType } from '../../../shared/file-management.ts';
import type { WorkTab } from '../../../shared/workbench.ts';
import { external, settings as assetSettings } from '../attachments/attachment-ui.tsx';
import { viewer, restricted } from '../../../shared/attachment-formats.ts';
import { workspacePaths } from './workbenchModel.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { LibraryUiModel } from './useLibraryUi.ts';
import type { TaskNavigationModel } from '../tasks/useTaskNavigation.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { WorkspaceStateModel } from './useWorkspaceState.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { WorkspaceDerivedModel } from './useWorkspaceDerived.ts';

export function useNavigation(
  {
    documentSavePort,
    documentTabsPort,
    workspaceDerivedPort,
  }: {
    documentSavePort: DocumentSaveModel;
    documentTabsPort: DocumentTabsModel;
    workspaceDerivedPort: WorkspaceDerivedModel;
  },
  {
    draftStatePort,
    libraryUiPort,
    workspaceStatePort,
    tabStatePort,
  }: {
    draftStatePort: DraftStateModel;
    libraryUiPort: LibraryUiModel;
    workspaceStatePort: WorkspaceStateModel;
    tabStatePort: TabStateModel;
  },
  taskNavigationPort: TaskNavigationModel,
) {
  const { panes, run, save, updateDraft } = documentSavePort;
  const { view, draftRef, setMessage, busyRef } = draftStatePort;
  const { sourceForShare, focusCard } = libraryUiPort;
  const { openTasks, showSide } = taskNavigationPort;
  const { showTab, setDocument } = documentTabsPort;
  const { workspaceRef, workspace } = workspaceStatePort;
  const { setMode, tabsRef } = tabStatePort;
  const { visible } = workspaceDerivedPort;
  function selectedText() {
    const editor = panes.active ? panes.editors.current.get(panes.focusId) : view.current;
    const path = panes.active?.path ?? draftRef.current?.path;
    if (!path || !editor || !/\.md$/i.test(path)) return;
    const { from, to } = editor.state.selection.main;
    return { path, selection: to > from ? editor.state.sliceDoc(from, to) : undefined };
  }
  function beginShare() {
    sourceForShare(selectedText());
    utility('share');
  }
  function fromSelection() {
    const source = selectedText();
    if (!source?.selection?.trim()) {
      setMessage('请先在笔记正文中选择内容。');
      return;
    }
    const line = source.selection.trim().replace(/[\r\n]+/g, ' ');
    const origin = panes.active ? panes.editors.current.get(panes.focusId) : view.current;
    const whole = origin?.state.doc.lineAt(origin.state.selection.main.from).text ?? line;
    if (
      /^\s*(?:[-*+]|\d+\.) \[[ xX]\]/.test(whole) &&
      !confirm(tr('navigation.thisSelectionIsAlreadyANoteTask'))
    ) {
      origin?.focus();
      return;
    }
    const link = confirm(tr('navigation.appendAWikiLinkToTheSource')) ? ' [[' + source.path.slice(0, -3) + ']]' : '';
    const value = line.replace(/^[-*+] \[[ xX]\]\s*/, '') + link;
    if (value.length > 500) {
      setMessage('任务限 500 字，请缩短选区。');
      return;
    }
    openTasks(null, true, value);
  }
  function utility(kind: 'assets' | 'review' | 'share') {
    void run(async () => {
      if (!(await save())) return;
      showTab({ kind, id: kind }, true);
      updateDraft(null);
    });
  }
  function openResource(path: string, line?: number, card?: string) {
    focusCard(card ? { path, id: card } : undefined);
    void open(path, line);
  }
  async function open(path: string, line?: number, expectedRevision?: string, newTab = false, navigating = false) {
    const previous = position();
    function track() {
      if (!navigating && previous && (previous.path !== path || (line && line !== previous.line)))
        writeLocal(routesKey(), { prior: [...route().prior, previous].slice(-100), next: [] });
    }
    panes.jump.cancel();
    if (draftRef.current?.path !== path && panes.locate(path, line, expectedRevision)) return;
    const sourceRoot = workspaceRef.current?.root;
    panes.focus();
    function goToSource(revision: string) {
      track();
      if (expectedRevision !== undefined && expectedRevision !== revision) {
        setMessage('来源笔记已变化，已打开最新版本。');
        return;
      }
      if (line === undefined) return;
      setMode('即时预览');
      const target = draftRef.current;
      if (sourceRoot && sourceRoot === workspaceRef.current?.root && target?.path === path)
        panes.jump.request(sourceRoot, '', String(target.editorKey), path, line);
    }
    if (draftRef.current?.path === path) {
      goToSource(draftRef.current.baseline.revision);
      return;
    }
    await run(async () => {
      if (!(await save())) return;
      if (attachmentType(path) && workspace) {
        const o = assetSettings(workspace.root),
          kind = viewer(path);
        if (
          !restricted(path) &&
          ((kind === 'pdf' && !o.pdf) ||
            (['docx', 'xlsx'].includes(kind) && !o.office) ||
            (['csv', 'tsv', 'code'].includes(kind) && !o.text))
        ) {
          await external(workspace.root, path);
          return;
        }
        if (kind !== 'pdf') {
          showTab({ id: 'tab:' + crypto.randomUUID(), kind: 'attachment', path }, false);
          updateDraft(null);
          return;
        }
      }
      if (/\.pdf$/i.test(path)) {
        showTab({ id: 'tab:' + crypto.randomUUID(), kind: 'pdf', path }, !newTab);
        updateDraft(null);
        return;
      }
      if (/\.base$/iu.test(path)) {
        showTab({ id: 'tab:' + crypto.randomUUID(), kind: 'base', path }, !newTab);
        updateDraft(null);
        return;
      }
      const note = await hostPlatform.vault.read(path);
      if (sourceRoot !== workspaceRef.current?.root) return;
      if (!note) throw new Error('该笔记已移动或删除。');
      setDocument(path, note, !newTab);
      goToSource(note.revision);
    });
  }

  function activateTab(tab: WorkTab) {
    if (tabsRef.current.active === tab.id) return;
    if (tab.kind === 'document') {
      void open(tab.path);
      return;
    }
    void run(async () => {
      if (!(await save())) return;
      showTab(tab, false);
      updateDraft(null);
    });
  }

  const available = useMemo(() => workspacePaths(visible), [visible]);
  const routesKey = () => 'reading:' + workspaceRef.current?.root;
  function route() {
    const record = readLocal<Route>(routesKey(), { prior: [], next: [] });
    const stops = (a: Stop[]) =>
      Array.isArray(a)
        ? a.filter((i) => i && typeof i.path === 'string' && Number.isInteger(i.line)).slice(-100)
        : [];
    return { prior: stops(record.prior), next: stops(record.next) };
  }
  function position(): Stop | undefined {
    const path = draftRef.current?.path,
      state = view.current?.state;
    return path ? { path, line: state ? state.doc.lineAt(state.selection.main.head).number : 1 } : undefined;
  }
  async function travel(dir: 'prior' | 'next') {
    if (!workspace || busyRef.current) return;
    const root = workspace.root;
    const { place, route: stack } = jump(route(), position(), dir, (p) => available.has(p));
    if (!place) {
      writeLocal(routesKey(), stack);
      setMessage('没有更多阅读记录。');
      return;
    }
    await open(place.path, place.line, undefined, false, true);
    if (root === workspaceRef.current?.root && (draftRef.current?.path === place.path || panes.owner(place.path)))
      writeLocal(routesKey(), stack);
  }
  useEffect(() => {
    const location = (event: Event) => {
      const { path, tool } = (event as CustomEvent).detail;
      if (!workspace || !available.has(path)) return;
      if (tool === 'locate') {
        showSide('files');
        setTimeout(() => window.dispatchEvent(new CustomEvent('reveal-note', { detail: path })), 50);
      } else if (['relative', 'reveal'].includes(tool))
        void run(async () => {
          await hostPlatform.vault.fileTool(workspace.root, path, tool);
        });
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        !e.altKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.metaKey ||
        !['ArrowLeft', 'ArrowRight'].includes(e.key) ||
        document.querySelector('[aria-modal=true]') ||
        (e.target as Element)?.closest?.('input,select,textarea')
      )
        return;
      e.preventDefault();
      void travel(e.key === 'ArrowLeft' ? 'prior' : 'next');
    };
    window.addEventListener('dt-location', location);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('dt-location', location);
      window.removeEventListener('keydown', key);
    };
  }, [workspace, available]);
  return { open, available, route, routesKey, activateTab, beginShare, utility, openResource, fromSelection };
}
export type NavigationModel = ReturnType<typeof useNavigation>;
