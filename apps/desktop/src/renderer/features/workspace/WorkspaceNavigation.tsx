import { tr, uiLabel } from '../../../i18n/index.ts';
import type { RailId } from '../../../shared/note-rail.ts';
import { NoteNavigation } from './navigation/NoteNavigation.tsx';
import { LibraryBig, ListChecks, PanelLeftOpen, Settings, type LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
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
  return (
    <button
      type="button"
      className="icon-button rail-button"
      data-settings={label === '设置' || undefined}
      data-create={label === '新建任务' || undefined}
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
  preview,
  customize,
  notify,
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
  preview?: RailId[];
  customize: () => void;
  notify: (message: string) => void;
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
            <NoteNavigation active={active} disabled={disabled} preview={preview} customize={customize} notify={notify}
              actions={{ newNote: create, daily: today, graph, canvas, bases: database, properties,
                attachments: assets, transfer: share, maintenance: review, brokenLinks }} />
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
