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

const groups: [string, [string, LucideIcon][]][] = [
  [
    '常规',
    [
      ['外观与主题', Palette],
      ['工作区布局', PanelsTopLeft],
      ['快捷键', Keyboard],
      ['启动与退出', Power],
    ],
  ],
  [
    '编辑器',
    [
      ['编辑器设置', TextCursorInput],
      ['Markdown', FileCode2],
      ['工具条与侧栏', PanelLeft],
    ],
  ],
  [
    '文件与数据',
    [
      ['文件树', FolderTree],
      ['文件关联', FileSymlink],
      ['附件管理', Paperclip],
      ['保存与恢复', Save],
      ['本地历史与备份', FileClock],
    ],
  ],
  [
    '连接与扩展',
    [
      ['数据同步', Cloud],
      ['网络与代理', Network],
      ['MCP 与 AI 工具', Plug],
    ],
  ],
  [
    '系统',
    [
      ['索引与性能', Gauge],
      ['偏好迁移', ArrowLeftRight],
      ['关于与更新', Info],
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
    <nav aria-label="设置分类">
      {groups.map(([group, entries]) => (
        <section key={group} aria-label={group}>
          <div className="pref-group">{group}</div>
          {entries.map(([name, Icon]) => {
            if (name === '文件关联' && !supportsAssociations()) return null;
            const history = name === '本地历史与备份';
            if (history && !backups) return null;
            return (
              <button
                key={name}
                ref={tab === name ? current : null}
                aria-pressed={history ? undefined : tab === name}
                onClick={history ? backups : () => show(name)}
              >
                <Icon aria-hidden size={16} />
                {name}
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
      <span>{label}</span>
      <div className="pref-preset">
        <input
          aria-label={label}
          type={numeric ? 'number' : 'text'}
          {...numeric}
          value={numeric && value === 0 ? '' : value}
          onChange={(e) => change(e.target.value)}
        />
        <ChevronDown size={15} aria-hidden />
        <select
          aria-label={label + '预设'}
          value={choices.includes(String(value)) ? value : ''}
          onChange={(e) => change(e.target.value)}
        >
          <option value="" disabled hidden>
            自定义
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
