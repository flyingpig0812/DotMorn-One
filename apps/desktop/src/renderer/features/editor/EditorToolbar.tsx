import { tr, uiLabel } from '../../../i18n/index.ts';
import {actionId, toolNames} from '../../../shared/preferences.ts';
import { cleanLayout, initialLayout, controls } from '../../../shared/preferences.ts';
import { useLocal } from '../../lib/local.ts';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  Highlighter,
  Underline,
  RemoveFormatting,
  ListTree,
  Superscript,
  Subscript,
  Keyboard,
  Network,
  Sigma,
  Info,
  MessageSquare,
  FilePlus,
  BookOpen,
  TextQuote,
  Ellipsis,
} from 'lucide-react';
import { Popup } from '../../ui/Popup.tsx';
import { tableActions } from './table-actions.ts';
import type { LucideIcon } from 'lucide-react';
import {
  Bold,
  Code2,
  FileCode2,
  Heading2,
  Heading3,
  Italic,
  Link,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  SquareCheck,
  Strikethrough,
  Table2,
  Undo2,
} from 'lucide-react';
import type { FormatAction } from './editor-format.ts';

type Control = { label: string; action: FormatAction; icon: LucideIcon };
const history: Control[] = [
  { label: '撤销', action: 'undo', icon: Undo2 },
  { label: '重做', action: 'redo', icon: Redo2 },
];
const inline: Control[] = [
  { label: '加粗', action: 'bold', icon: Bold },
  { label: '斜体', action: 'italic', icon: Italic },
  { label: '删除线', action: 'strike', icon: Strikethrough },
  { label: '行内代码', action: 'inline-code', icon: Code2 },
];
const blocks: Control[] = [
  { label: '引用', action: 'quote', icon: Quote },
  { label: '无序列表', action: 'bullet', icon: List },
  { label: '有序列表', action: 'number', icon: ListOrdered },
  { label: '任务框', action: 'task', icon: SquareCheck },
];
const insert: Control[] = [
  { label: '插入链接', action: 'link', icon: Link },
  { label: '插入代码块', action: 'code-block', icon: FileCode2 },
  { label: '插入表格', action: 'table', icon: Table2 },
  { label: '插入分隔线', action: 'rule', icon: Minus },
];

export function EditorToolbar({ disabled, act }: { disabled: boolean; act: (action: FormatAction) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const [width, measure] = useState(0);
  const [menu, show] = useState<{ x: number; y: number; owner: Document }>();
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width));
    observer.observe(bar.current!);
    return () => observer.disconnect();
  }, []);
  const [settings] = useLocal('appearance', initialLayout);
  const layout = cleanLayout(settings);
  const custom = !!layout.omit.length || controls.some((name, i) => layout.tools[i] !== name);

  const extras: Control[] = [
    { label: '目录', icon: ListTree, action: 'toc' },
    { label: '高亮', icon: Highlighter, action: 'highlight' },
    { label: '下划线', icon: Underline, action: 'underline' },
    { label: '清除格式', icon: RemoveFormatting, action: 'clear' },
    { label: '生成静态目录', icon: ListTree, action: 'staticToc' },
    { label: '上标', icon: Superscript, action: 'sup' },
    { label: '下标', icon: Subscript, action: 'sub' },
    { label: '键盘按键', icon: Keyboard, action: 'kbd' },
    { label: '提示块', icon: Info, action: 'tip' },
    { label: '公式', icon: Sigma, action: 'math' },
    { label: 'Mermaid 图表', icon: Network, action: 'diagram' },
    { label: '脚注', icon: BookOpen, action: 'footnote' },
    { label: '注释', icon: MessageSquare, action: 'comment' },
    { label: '嵌入笔记', icon: FilePlus, action: 'embed' },
    { label: '折叠内容', icon: TextQuote, action: 'details' },
  ];

  const defaults: Control[] = [
    ...history,
    { label: '二级标题', action: { heading: 2 }, icon: Heading2 },
    inline[0],
    inline[1],
    inline[3],
    blocks[1],
    blocks[3],
    insert[1],
    insert[0],
    insert[2],
    { label: '三级标题', action: { heading: 3 }, icon: Heading3 },
    inline[2],
    blocks[0],
    blocks[2],
    insert[3],
  ];
  const configured = custom
    ? layout.tools
        .map((t) => defaults.find((c) => c.label === toolNames[t])!)
        .filter(Boolean)
        .sort((a, b) => Number(layout.omit.includes(actionId(toolNames, a.label))) - Number(layout.omit.includes(actionId(toolNames, b.label))))
    : defaults;
  const visible = configured.length - layout.omit.length;
  const priority = [...configured.slice(0, visible), ...extras, ...configured.slice(visible)];
  const count = Math.min(visible + 4, Math.max(0, Math.floor((width - 55) / 34)));
  function button({ label, action, icon: Icon }: Control) {
    return (
      <button
        className="icon-button"
        data-style={typeof action === 'string' ? action : undefined}
        type="button"
        key={label}
        disabled={disabled}
        aria-label={uiLabel(label)}
        title={uiLabel(label)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => act(action)}
      >
        <Icon size={16} aria-hidden="true" />
      </button>
    );
  }
  return (
    <div ref={bar} className="editor-toolbar" role="toolbar" aria-label={tr('editor.markdownToolbar')}>
      <>
        <div className="format-group">{priority.slice(0, count).map(button)}</div>
        <button
          disabled={disabled}
          className="icon-button format-more"
          title={tr('editor.moreEditingActions')}
          aria-label={tr('editor.moreEditingActions')}
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            show({ x: box.right - 202, y: box.bottom, owner: e.currentTarget.ownerDocument });
          }}
        >
          <Ellipsis size={16} />
        </button>
        {menu && (
          <Popup {...menu} title={tr('editor.moreEditingActions')} dismiss={() => show(undefined)}>
            {priority.slice(count).map(({ label, action, icon: Icon }) => (
              <button key={label} role="menuitem" onClick={() => act(action)}>
                <Icon />
                {uiLabel(label)}
              </button>
            ))}
            <hr />
            {[1, 2, 3, 4, 5, 6].map((heading) => (
              <button key={heading} role="menuitem" onClick={() => act({ heading })}>
                H{heading} {tr('canvas.heading')}
              </button>
            ))}
            <hr />
            {tableActions.map((table) => (
              <button role="menuitem" key={table} onClick={() => act({ table })}>
                {table}
              </button>
            ))}
          </Popup>
        )}
      </>
    </div>
  );
}
