import { platform as hostPlatform } from '../../../platform/index.ts';
import { closedLimit, validClosed, type Closed, type TabHistory } from '../../../shared/workspace-view.ts';
import { bindings } from '../settings/keyboard-shortcuts.ts';
import { useRef } from 'react';
import { readLocal, writeLocal } from '../../lib/local.ts';
import type { WorkTab } from '../../../shared/workbench.ts';
import { workspacePaths } from '../workspace/workbenchModel.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { TabStateModel } from './useTabState.ts';
import type { NavigationModel } from '../workspace/useNavigation.ts';
import type { DocumentTabsModel } from './useDocumentTabs.ts';

export function useTabHistory(
  {
    workspaceStatePort,
    draftStatePort,
    tabStatePort,
  }: { workspaceStatePort: WorkspaceStateModel; draftStatePort: DraftStateModel; tabStatePort: TabStateModel },
  {
    documentSavePort,
    documentTabsPort,
  }: { documentSavePort: DocumentSaveModel; documentTabsPort: DocumentTabsModel },
  navigationPort: NavigationModel,
) {
  const { workspaceRef } = workspaceStatePort;
  const { busyRef, setMessage, draftRef } = draftStatePort;
  const { panes, run, save, updateDraft } = documentSavePort;
  const { tabsRef } = tabStatePort;
  const { open, available } = navigationPort;
  const { applyTabs, newHome, acceptNote, showTab } = documentTabsPort;
  const closedKey = () => 'closed:' + workspaceRef.current?.root;
  const closed = () =>
    readLocal<Closed[]>(closedKey(), []).filter(
      (t) => t && typeof t.path === 'string' && Number.isInteger(t.index),
    );
  const reopening = useRef(false);
  async function reopen(items?: Closed[]) {
    const library = workspaceRef.current;
    if (!library || busyRef.current || reopening.current) return;
    const stack = closed();
    const valid = validClosed(stack, workspacePaths(library.entries));
    const requested = items ?? valid.slice(0, 1);
    if (!requested.length) {
      setMessage(stack.length ? '最近关闭的文件已移动或删除。' : '没有可恢复的标签页。');
      return;
    }
    reopening.current = true;
    try {
      for (const request of requested) {
        if (workspaceRef.current?.root !== library.root || busyRef.current) break;
        const item = valid.find(
          (t) => t.path === request.path && t.group === request.group && t.index === request.index,
        );
        if (!item || !stack.includes(item)) continue;
        if (!panes.locate(item.path)) {
          const previous = tabsRef.current.tabs;
          if (item.side && !previous.some((t) => 'path' in t && t.path === item.path)) {
            await run(async () => {
              await panes.add(library.root, item.path, item.side!, item.index);
            });
            if (!panes.owner(item.path)) break;
          } else {
            await open(item.path, undefined, undefined, true);
            const { tabs, active } = tabsRef.current;
            const tab = tabs.find((t) => t.id === active);
            if (!tab || !('path' in tab) || tab.path !== item.path) break;
            if (!previous.includes(tab)) {
              const next = tabs.filter((t) => t !== tab);
              next.splice(Math.max(next.filter((t) => t.pinned).length, item.index), 0, tab);
              applyTabs(next, active);
            }
          }
        }
        // 先确认本项已恢复。若中途遇到保存冲突或无法打开的文件，余下的记录仍可重试。
        if (workspaceRef.current?.root !== library.root) break;
        stack.splice(stack.indexOf(item), 1);
        if (!writeLocal(closedKey(), stack)) {
          setMessage('标签已打开，最近关闭记录保存失败。');
          break;
        }
      }
    } finally {
      reopening.current = false;
    }
  }
  const tabHistory: TabHistory = {
    read: () => validClosed(closed(), available),
    reopen,
    get shortcut() {
      return bindings().reopen;
    },
  };

  function closePane(id: string, path: string, how = 'one') {
    void run(async () => {
      const group = panes.current.current.groups.find((g) => g.id === id);
      const at = group?.pages.findIndex((p) => p.path === path) ?? -1;
      if (!group || at < 0) return;
      const targets = group.pages.filter(
        (p, i) =>
          !p.pinned && (how === 'one' ? i === at : how === 'right' ? i > at : how === 'other' ? i !== at : true),
      );
      if (!targets.length) return;
      for (const page of targets) if (!(await panes.save(id, page.path))) return;
      if (
        targets.some((t) => {
          const latest = panes.page(id, t.path);
          return !latest || latest.key !== t.key || latest.text !== latest.baseline.text || latest.conflict;
        })
      )
        return;
      const groupKey = crypto.randomUUID();
      const stack = targets.map((t) => ({
        group: groupKey,
        path: t.path,
        index: group.pages.indexOf(t),
        side: group.side,
      }));
      writeLocal(closedKey(), [...stack.reverse(), ...closed()].slice(0, closedLimit));
      const kept = group.pages.filter((t) => !targets.includes(t));
      const adjacent = kept[Math.min(at, kept.length - 1)];
      panes.mapPaths((name) => (targets.some((t) => t.path === name) ? null : name));
      if (adjacent && targets.some((t) => t.path === group.active)) panes.locate(adjacent.path);
    });
  }

  function closeTab(tab: WorkTab, how = 'one') {
    void run(async () => {
      const current = tabsRef.current;
      const position = current.tabs.findIndex((item) => item.id === tab.id);
      if (position < 0 || (how === 'one' && tab.pinned)) return;
      const remaining = current.tabs.filter(
        (item, i) =>
          item.pinned ||
          (how === 'right'
            ? i <= position
            : how === 'other'
              ? i === position
              : how === 'one'
                ? i !== position
                : false),
      );
      const batch = crypto.randomUUID();
      const dropped = current.tabs.flatMap((t, index) =>
        'path' in t && !remaining.includes(t) ? [{ path: t.path, index, group: batch }] : [],
      );
      const remember = () => {
        if (dropped.length) writeLocal(closedKey(), [...dropped.reverse(), ...closed()].slice(0, closedLimit));
      };
      if (remaining.some((t) => t.id === current.active)) {
        remember();
        applyTabs(remaining, current.active);
        return;
      }
      if (draftRef.current?.conflict !== undefined || !(await save(false))) return;
      let target =
        (tab.kind === 'tasks' && remaining.find((item) => item.id === current.lastNoteTab)) ||
        remaining[Math.min(position, remaining.length - 1)];
      if (!target) target = newHome();
      if (target.kind === 'document') {
        const note = await hostPlatform.vault.read(target.path);
        if (note) acceptNote(target.path, note);
        else {
          remaining.splice(remaining.indexOf(target), 1);
          target = newHome();
          updateDraft(null);
          setMessage('目标标签中的文件已移动或删除。');
        }
      } else updateDraft(null);
      remember();
      showTab(target, false, remaining);
    });
  }
  return { closeTab, closedKey, closed, closePane, reopen, tabHistory };
}
export type TabHistoryModel = ReturnType<typeof useTabHistory>;
