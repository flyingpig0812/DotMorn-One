import { tr, uiLabel } from '../../../i18n/index.ts';
import { supportsAssociations } from '../../../platform/fileAssociations.ts';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Palette,
  PanelsTopLeft,
  Keyboard,
  Power,
  TextCursorInput,
  FileCode2,
  PanelLeft,
  FolderTree,
  FileSymlink,
  Paperclip,
  Save,
  FileClock,
  Cloud,
  Network,
  Plug,
  Gauge,
  ArrowLeftRight,
  Info,
  ChevronDown,
  type LucideIcon,
} from 'lucide-react';

export const pageNames: Record<string, string> = {
  "appearance": "外观与主题",
  "layout": "工作区布局",
  "shortcuts": "快捷键",
  "startup": "启动与退出",
  "editor": "编辑器设置",
  "markdown": "Markdown",
  "toolbar": "工具条与侧栏",
  "files": "文件树",
  "associations": "文件关联",
  "attachments": "附件管理",
  "save": "保存与恢复",
  "history": "本地历史与备份",
  "sync": "数据同步",
  "network": "网络与代理",
  "mcp": "MCP 与 AI 工具",
  "index": "索引与性能",
  "migration": "偏好迁移",
  "about": "关于与更新"
};

const groups: [string, [string, LucideIcon][]][] = [
  [
    '常规',
    [
      ['appearance', Palette],
      ['layout', PanelsTopLeft],
      ['shortcuts', Keyboard],
      ['startup', Power],
    ],
  ],
  [
    '编辑器',
    [
      ['editor', TextCursorInput],
      ['markdown', FileCode2],
      ['toolbar', PanelLeft],
    ],
  ],
  [
    '文件与数据',
    [
      ['files', FolderTree],
      ['associations', FileSymlink],
      ['attachments', Paperclip],
      ['save', Save],
      ['history', FileClock],
    ],
  ],
  [
    '连接与扩展',
    [
      ['sync', Cloud],
      ['network', Network],
      ['mcp', Plug],
    ],
  ],
  [
    '系统',
    [
      ['index', Gauge],
      ['migration', ArrowLeftRight],
      ['about', Info],
    ],
  ],
];

export function SettingsNavigation({
  tab,
  show,
  backups,
}: {
  tab: string;
  show: (name: string) => void;
  backups?: () => void;
}) {
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' });
  }, [tab]);
  return (
    <nav aria-label={tr('settings.settingsCategories')}>
      {groups.map(([group, entries]) => (
        <section key={group} aria-label={uiLabel(group)}>
          <div className="pref-group">{uiLabel(group)}</div>
          {entries.map(([name, Icon]) => {
            if (name === 'associations' && !supportsAssociations()) return null;
            const history = name === 'history';
            if (history && !backups) return null;
            return (
              <button
                key={name}
                ref={tab === name ? current : null}
                aria-pressed={history ? undefined : tab === name}
                onClick={history ? backups : () => show(name)}
              >
                <Icon aria-hidden size={16} />
                {uiLabel(pageNames[name])}
              </button>
            );
          })}
        </section>
      ))}
    </nav>
  );
}

export function PresetField({
  label,
  value,
  choices,
  change,
  numeric,
}: {
  label: string;
  value: string | number;
  choices: string[];
  change: (value: string) => void;
  numeric?: { min: number; max: number; step: number };
}) {
  return (
    <div className="pref-field">
      <span>{uiLabel(label)}</span>
      <div className="pref-preset">
        <input
          aria-label={uiLabel(label)}
          type={numeric ? 'number' : 'text'}
          {...numeric}
          value={numeric && value === 0 ? '' : value}
          onChange={(e) => change(e.target.value)}
        />
        <ChevronDown size={15} aria-hidden />
        <select
          aria-label={uiLabel(label) + tr('settings.preset')}
          value={choices.includes(String(value)) ? value : ''}
          onChange={(e) => change(e.target.value)}
        >
          <option value="" disabled hidden>
            {tr('canvas.custom')}
          </option>
          {choices.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
