import { platform as hostPlatform } from '../../../platform/index.ts';
import { type Stop } from '../../../shared/locations.ts';
import { type OpenPane } from '../tabs/PaneButtons.tsx';
import { compressChoice } from '../attachments/image-tools.ts';
import { attachmentLink } from '../attachments/attachment-link.ts';
import type { EditorView } from 'codemirror';
import { type CreateKind } from './TreeTools.tsx';
import { readLocal, writeLocal } from '../../lib/local.ts';
import { type FileAction } from './FileActions.tsx';
import { under, type MovePreview, type MoveRequest, type TrashItem } from '../../../shared/file-management.ts';
import { noteChoices } from '../../../shared/knowledge.ts';
import type { WorkTab } from '../../../shared/workbench.ts';
import { settings as assetSettings, sendFiles } from '../attachments/attachment-ui.tsx';
import { errors } from '../../../shared/attachment-formats.ts';
import { noteTitle as titleFor, isCanvas } from '../../../shared/format.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';
import type { DocumentTabsModel } from '../tabs/useDocumentTabs.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { LibraryUiModel } from '../workspace/useLibraryUi.ts';
import type { KnowledgeStateModel } from '../knowledge/useKnowledgeState.ts';
import type { IndexRefreshModel } from '../background/useIndexRefresh.ts';
import type { DraftRecoveryModel } from '../recovery/useDraftRecovery.ts';
import type { TabHistoryModel } from '../tabs/useTabHistory.ts';
import type { NavigationModel } from '../workspace/useNavigation.ts';

export function useFileActions(
  {
    documentSavePort,
    documentTabsPort,
    indexRefreshPort,
  }: {
    documentSavePort: DocumentSaveModel;
    documentTabsPort: DocumentTabsModel;
    indexRefreshPort: IndexRefreshModel;
  },
  {
    workspaceStatePort,
    tabStatePort,
    draftStatePort,
    libraryUiPort,
    knowledgeStatePort,
  }: {
    workspaceStatePort: WorkspaceStateModel;
    tabStatePort: TabStateModel;
    draftStatePort: DraftStateModel;
    libraryUiPort: LibraryUiModel;
    knowledgeStatePort: KnowledgeStateModel;
  },
  draftRecoveryPort: DraftRecoveryModel,
  { tabHistoryPort, navigationPort }: { tabHistoryPort: TabHistoryModel; navigationPort: NavigationModel },
) {
  const { run, panes, updateDraft, save, auto } = documentSavePort;
  const { workspaceRef } = workspaceStatePort;
  const { tabsRef, setPanels, setMode } = tabStatePort;
  const { applyTabs, newHome, acceptNote, showTab, setDocument, updateEntries, updateShortcuts } =
    documentTabsPort;
  const { busyRef, setMessage, draftRef, view } = draftStatePort;
  const {
    setFileAction,
    setName,
    setTemplate,
    setCreateFolder,
    setCreateAs,
    createAs,
    createFolder,
    name,
    template,
    fileAction,
  } = libraryUiPort;
  const { setLeftView, shortcutsRef, setGraph } = knowledgeStatePort;
  const { refreshIndex } = indexRefreshPort;
  const { refreshDrafts, refreshFiles } = draftRecoveryPort;
  const { closedKey, closed } = tabHistoryPort;
  const { route, routesKey } = navigationPort;
  const putInPane: OpenPane = (path, side) =>
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !(await saveBeforeFileChange())) return;
      await panes.add(root, path, side);
      if (side === 'window') {
        const old = tabsRef.current;
        const list = old.tabs.filter((t) => !('path' in t && t.path === path));
        if (list.some((t) => t.id === old.active)) applyTabs(list, old.active);
        else {
          const home = newHome();
          applyTabs([...list, home], home.id);
          updateDraft(null);
        }
      }
    });
  async function mergePages(paths: string[]) {
    if (!paths.length || !(await save())) return false;
    const list = tabsRef.current.tabs.slice();
    let last: WorkTab | undefined;
    for (const path of paths) {
      last = list.find((t) => 'path' in t && t.path === path);
      if (!last) {
        const id = 'tab:' + crypto.randomUUID();
        last = /\.base$/i.test(path) ? { kind: 'base', path, id } : { kind: 'document', path, id };
        list.push(last);
      }
    }
    if (!last || !('path' in last)) return false;
    const n = last.kind === 'document' ? await hostPlatform.vault.read(last.path) : null;
    if (last.kind === 'document' && !n) throw Error('文件已移动或删除，已保留原窗格。');
    applyTabs(list, last.id);
    panes.focus();
    if (n) acceptNote(last.path, n);
    else updateDraft(null);
    return true;
  }

  function showCreate(kind: CreateKind | 'copy' | 'daily', folder = '') {
    if (busyRef.current) return;
    setMessage('');
    setFileAction(null);
    if (kind !== 'daily' && kind !== 'copy') {
      setLeftView('files');
      setPanels((old) => ({ ...old, left: true }));
    }
    setName(kind === 'copy' && draftRef.current ? titleFor(draftRef.current.path) + '（副本）' : '');
    const preferred =
      folder.toLowerCase() === 'templates'
        ? ''
        : readLocal('template:' + kind + ':' + workspaceRef.current?.root, '');
    if (preferred && !noteChoices(workspaceRef.current?.entries ?? []).some((n) => n.path === preferred)) {
      setMessage('默认模板已失效，可选择空白或其他模板。');
      setTemplate('');
    } else setTemplate(preferred);
    setCreateFolder(folder);
    setCreateAs(kind);
  }

  function createNote() {
    if (createAs === 'folder') {
      addFolder(createFolder, name);
      return;
    }
    if (!createAs || (createAs !== 'daily' && !name.trim())) return;
    void run(async () => {
      if (createAs !== 'copy' && !(await save())) return;
      const original = draftRef.current;
      const text = createAs === 'copy' ? original?.text : undefined;
      if (createAs === 'base') {
        const root = workspaceRef.current?.root;
        if (!root) return;
        const { path } = await hostPlatform.bases.createBase(root, name, createFolder);
        showTab({ id: 'tab:' + crypto.randomUUID(), kind: 'base', path }, true);
        updateDraft(null);
      } else {
        const created =
          createAs === 'daily'
            ? await hostPlatform.vault.today(template || undefined)
            : createAs === 'canvas' || (createAs === 'copy' && original && isCanvas(original.path))
              ? await hostPlatform.vault.createCanvas(name, text, createFolder)
              : await hostPlatform.vault.create(
                  name,
                  text,
                  createAs === 'new' ? template : undefined,
                  createFolder,
                );
        if (createAs === 'copy' && original) auto.forget(String(original.editorKey));
        setDocument(created.path, created.note);
        setMode('即时预览');
      }
      setCreateAs(null);
      updateEntries(await hostPlatform.vault.list());
      if (workspaceRef.current) void refreshIndex(workspaceRef.current.root).catch(() => {});
    });
  }

  function chooseFileAction(action: FileAction | null) {
    if (busyRef.current) return;
    setMessage('');
    if (action) setCreateAs(null);
    setFileAction(action);
  }

  async function saveBeforeFileChange() {
    if (draftRef.current?.conflict !== undefined) {
      setMessage('请先处理当前笔记的外部修改。');
      return false;
    }
    return save();
  }

  function moveFile(input: MoveRequest | MovePreview) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !(await saveBeforeFileChange())) return;
      const preview = 'token' in input ? input : await hostPlatform.vault.previewMove(root, input);
      // 没有引用变动或警告时直接完成，落盘前主进程仍会复核预览和文件指纹。
      if (!('token' in input) && (preview.changes.length || preview.warnings.length)) {
        setFileAction({ kind: 'preview', preview });
        return;
      }
      const { from, to, affected } = await hostPlatform.vault.move(root, preview.token);
      await refreshDrafts(root);
      panes.moved(from, to);
      const current = tabsRef.current;
      const map = (file: string) => (under(file, from) ? to + file.slice(from.length) : file);
      writeLocal(
        closedKey(),
        closed().map((t) => ({ ...t, path: map(t.path) })),
      );
      const old = route(),
        remap = (t: Stop) => ({ ...t, path: map(t.path) });
      writeLocal(routesKey(), { prior: old.prior.map(remap), next: old.next.map(remap) });
      const savedShortcuts = shortcutsRef.current;
      updateShortcuts({
        favorites: savedShortcuts.favorites.map(map),
        recent: savedShortcuts.recent.map(map),
      });
      const next = current.tabs.map((tab): WorkTab => {
        if ('path' in tab && under(tab.path, from)) {
          const path = map(tab.path);
          return { ...tab, path, id: tab.id.startsWith('tab:') ? tab.id : 'tab:' + crypto.randomUUID() };
        }
        return tab.kind === 'graph' && tab.focus ? { ...tab, focus: map(tab.focus) } : tab;
      });
      const activeTab = next[current.tabs.findIndex((tab) => tab.id === current.active)];
      applyTabs(next, activeTab.id);
      setFileAction(null);
      const draft = draftRef.current;
      if (draft && (under(draft.path, from) || affected.includes(draft.path))) {
        const nextPath = map(draft.path);
        const note = await hostPlatform.vault.read(nextPath);
        if (note) acceptNote(nextPath, note);
        else updateDraft(null);
      }
      if (activeTab.kind === 'graph') setGraph(await hostPlatform.knowledge.graph());
      await refreshFiles(root);
    });
  }

  function trashFile(file: string) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root || !(await saveBeforeFileChange())) return;
      await hostPlatform.vault.trash(root, file);
      await refreshDrafts(root);
      panes.removed(file);
      const savedShortcuts = shortcutsRef.current;
      updateShortcuts({
        favorites: savedShortcuts.favorites.filter((item) => !under(item, file)),
        recent: savedShortcuts.recent.filter((item) => !under(item, file)),
      });
      const current = tabsRef.current;
      const next = current.tabs.filter((tab) => !('path' in tab) || !under(tab.path, file));
      if (!next.some((tab) => tab.id === current.active)) {
        const home = newHome();
        next.push(home);
        applyTabs(next, home.id);
        updateDraft(null);
      } else applyTabs(next, current.active);
      setFileAction(null);
      await refreshFiles(root);
    });
  }

  function showTrash() {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (root) setFileAction({ kind: 'trash', root, items: await hostPlatform.vault.listTrash(root) });
    });
  }

  function purgeFile(item: TrashItem) {
    if (fileAction?.kind !== 'trash' || fileAction.confirmId !== item.id) return;
    const { root, items } = fileAction;
    void run(async () => {
      if (workspaceRef.current?.root !== root) throw new Error('笔记库已切换，请重新打开回收站。');
      let remaining = items;
      try {
        await hostPlatform.vault.purgeTrash(root, item);
        remaining = items.filter((entry) => entry.id !== item.id);
      } finally {
        // 刷新时保留同一个列表组件。记录被其他窗口恢复或移除后也不再保留旧确认。
        const latest = await hostPlatform.vault.listTrash(root).catch(() => remaining);
        if (workspaceRef.current?.root === root) setFileAction({ kind: 'trash', root, items: latest });
      }
    });
  }

  function restoreFile(id: string, alternate?: string) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root) return;
      await hostPlatform.vault.restoreTrash(root, id, alternate);
      await refreshDrafts(root);
      setFileAction({ kind: 'trash', root, items: await hostPlatform.vault.listTrash(root) });
      await refreshFiles(root);
    });
  }

  function addFolder(parent: string, name: string) {
    void run(async () => {
      const root = workspaceRef.current?.root;
      if (!root) return;
      await hostPlatform.vault.createFolder(root, parent, name);
      setCreateAs(null);
      setFileAction(null);
      await refreshFiles(root);
    });
  }

  function addAttachments(files: File[], editor: EditorView, dropPosition?: number) {
    const group = panes.current.current.groups.find((g) => panes.editors.current.get(g.id) === editor);
    const draft = editor === view.current ? draftRef.current : group?.pages.find((p) => p.path === group.active);
    const root = workspaceRef.current?.root;
    if (!root || !draft || isCanvas(draft.path)) return;
    const { from, to } =
      dropPosition === undefined ? editor.state.selection.main : { from: dropPosition, to: dropPosition };
    void run(async () => {
      const issues = errors(files, assetSettings(root));
      if (issues.length) throw Error(issues.join('\n'));
      const base = editor.state.doc;
      if (readLocal('compress:' + root, false)) {
        const selected: File[] = [];
        for (const f of files) {
          if (f.size > 12 * 1024 ** 2) {
            selected.push(f);
            continue;
          }
          const result = await compressChoice(f, editor.dom.ownerDocument);
          if (!result) return;
          selected.push(result);
        }
        files = selected;
      }
      if (editor.state.doc !== base || !editor.dom.isConnected) throw Error('原文已变化，请重新粘贴');
      const attachments = await sendFiles(root, draft.path, files);
      if (!attachments.length) {
        setMessage('已跳过全部附件');
        return;
      }
      if (editor.state.doc !== base || !editor.dom.isConnected)
        throw Error('附件已导入，原文已变化，请从附件管理核对');
      const links = attachments.map(
        ({ path, label, image }) => (image ? '!' : '') + attachmentLink(path, '', label),
      );
      const insert = editor.state.toText(links.join(editor.state.lineBreak));
      editor.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
        scrollIntoView: true,
        userEvent: 'input.paste',
      });
      editor.focus();
      await refreshFiles(root);
    });
  }
  return {
    showCreate,
    putInPane,
    mergePages,
    addAttachments,
    showTrash,
    createNote,
    chooseFileAction,
    moveFile,
    saveBeforeFileChange,
    trashFile,
    addFolder,
    restoreFile,
    purgeFile,
  };
}
export type FileActionsModel = ReturnType<typeof useFileActions>;
