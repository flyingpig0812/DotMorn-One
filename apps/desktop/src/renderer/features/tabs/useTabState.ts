import { useEffect, useRef, useState } from 'react';
import { captureEditor } from '../editor/EditorEntry.tsx';
import type { EditorMode, WorkTab } from '../../../shared/workbench.ts';
import { firstTab } from '../workspace/workbenchModel.ts';
import type { TaskStateModel } from '../tasks/useTaskState.ts';

export function useTabState(taskStatePort: TaskStateModel) {
  const { taskSidebar, taskFilters } = taskStatePort;
  const [mode, setMode] = useState<EditorMode>('即时预览');
  const [tabs, setTabs] = useState<WorkTab[]>([firstTab]);
  const [active, setActive] = useState(firstTab.id);
  const tabsRef = useRef<{ tabs: WorkTab[]; active: string; lastNoteTab: string | null }>({
    tabs: [firstTab],
    active: firstTab.id,
    lastNoteTab: firstTab.id,
  });
  const nextTab = useRef(0);
  const [panels, setPanels] = useState({ left: true, right: true });
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [width, setWidth] = useState(window.innerWidth);
  const [manual, override] = useState({ rail: false, right: false });
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const [splitTabs, setSplitTabs] = useState<HTMLDivElement | null>(null);
  const notePosition = useRef<{ path: string; revision: string; state: ReturnType<typeof captureEditor> } | null>(
    null,
  );
  const layout = { mode, panels, railCollapsed, taskSidebar, taskView: taskFilters };
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  return {
    tabsRef,
    layoutRef,
    setTabs,
    setActive,
    nextTab,
    notePosition,
    setPanels,
    setMode,
    mode,
    setRailCollapsed,
    override,
    tabs,
    active,
    panels,
    railCollapsed,
    manual,
    width,
    setSplitTabs,
    splitTabs,
  };
}
export type TabStateModel = ReturnType<typeof useTabState>;
