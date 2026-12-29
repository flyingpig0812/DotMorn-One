import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { actionId, railNames, cleanLayout, dailyNoteLabel, initialLayout } from '../../../shared/preferences.ts';
import { useLocal } from '../../lib/local.ts';
import { ScanSearch, FolderSync } from 'lucide-react';
import { Paperclip } from 'lucide-react';
import { Settings } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import {
  CalendarDays,
  FilePlus2,
  LayoutGrid,
  LibraryBig,
  Link2Off,
  ListChecks,
  Network,
  PanelLeftOpen,
  Table2,
  TableProperties,
  type LucideIcon,
} from 'lucide-react';
import { ThemeMenu } from '../settings/ThemePicker.tsx';
import type { ThemeChoice } from '../../../shared/theme.ts';
import type { WorkTab } from '../../../shared/workbench.ts';

export function RailAction({
  icon: Icon,
  label,
  title = label,
  selected,
  disabled,
  onClick,
  badge,
  expanded,
}: {
  icon: LucideIcon;
  label: string;
  title?: string;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
  badge?: number;
  expanded?: boolean;
}) {
  const [pref] = useLocal('appearance', initialLayout);
  if (cleanLayout(pref).rail.includes(actionId(railNames, label))) return null;
  return (
    <button
      type="button"
      className="icon-button rail-button"
      data-settings={label === '设置' || undefined}
      data-create={label === '新建任务' || label === '新建笔记' || undefined}
      title={uiLabel(title)}
      aria-label={uiLabel(title)}
      aria-pressed={selected}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={17} aria-hidden="true" />
      <span className="rail-label">{uiLabel(label)}</span>
      {!!badge && (
        <span className="task-rail-badge" aria-hidden="true">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  );
}

export function WorkspaceNavigation({
  active,
  disabled,
  sidebar,
  toggleSidebar,
  libraryTools,
  taskTools,
  activeTaskCount,
  share,
  review,
  assets,
  notes,
  tasks,
  create,
  graph,
  canvas,
  database,
  today,
  properties,
  brokenLinks,
  theme,
  settings,
  selectTheme,
}: {
  active: WorkTab;
  disabled: boolean;
  sidebar: boolean;
  toggleSidebar: () => void;
  libraryTools: ReactNode;
  taskTools: Ref<HTMLDivElement>;
  activeTaskCount: number;
  settings: () => void;
  theme: ThemeChoice;
  selectTheme: (theme: ThemeChoice) => void;
  notes: () => void;
  tasks: () => void;
  create: () => void;
  graph: () => void;
  canvas: () => void;
  database: () => void;
  today: () => void;
  share: () => void;
  review: () => void;
  assets: () => void;
  properties: () => void;
  brokenLinks: () => void;
}) {
  const taskMode = active.kind === 'tasks';
  return (
    <div className="tool-rail" role="toolbar" aria-label={tr('navigation.workbenchTools')} aria-orientation="vertical">
      <div className="rail-primary">
        <RailAction icon={LibraryBig} label="笔记" onClick={notes} selected={!taskMode} disabled={disabled} />
        <RailAction
          icon={ListChecks}
          label="任务清单"
          badge={activeTaskCount}
          onClick={tasks}
          selected={taskMode}
          title={activeTaskCount ? tr('native.pendingTasks', {count: activeTaskCount}) : tr('navigation.tasks')}
          disabled={disabled}
        />
      </div>
      <div className="rail-actions">
        {!sidebar && (
          <RailAction
            icon={PanelLeftOpen}
            label={taskMode ? '任务分类' : '显示侧栏'}
            title={tr('navigation.toggleLeftSidebar')}
            selected={false}
            onClick={toggleSidebar}
          />
        )}
        {taskMode ? (
          <div className="task-tools" ref={taskTools} />
        ) : (
          <>
            {!sidebar && libraryTools}
            <RailAction icon={FilePlus2} label="新建笔记" onClick={create} disabled={disabled} />
            <RailAction
              icon={CalendarDays}
              label={dailyNoteLabel}
              title={tr('interfaceText.daily')}
              onClick={today}
              disabled={disabled}
            />
            <RailAction
              icon={Network}
              label="关系图谱"
              title={tr('navigation.openGraphView')}
              selected={active.kind === 'graph'}
              onClick={graph}
              disabled={disabled}
            />
            <RailAction icon={LayoutGrid} label="白板" title={tr('common.newCanvas')} onClick={canvas} disabled={disabled} />
            <RailAction icon={Table2} label="数据库" title={tr('common.newBase')} onClick={database} disabled={disabled} />
            <RailAction
              icon={TableProperties}
              label="笔记属性"
              selected={active.kind === 'properties'}
              onClick={properties}
              disabled={disabled}
            />
            <RailAction
              icon={Paperclip}
              label="附件管理"
              selected={active.kind === 'assets'}
              onClick={assets}
              disabled={disabled}
            />
            <RailAction
              icon={FolderSync}
              label="导入与导出"
              selected={active.kind === 'share'}
              onClick={share}
              disabled={disabled}
            />
            <RailAction
              icon={ScanSearch}
              label="知识库整理"
              selected={active.kind === 'review'}
              onClick={review}
              disabled={disabled}
            />
            <RailAction
              icon={Link2Off}
              label="断链检查"
              selected={active.kind === 'broken-links'}
              onClick={brokenLinks}
              disabled={disabled}
            />
          </>
        )}
      </div>
      <div className="rail-footer">
        <ThemeMenu value={theme} select={selectTheme} />
        <RailAction icon={Settings} label="设置" onClick={settings} />
      </div>
    </div>
  );
}
