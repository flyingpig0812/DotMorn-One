import { tr, uiLabel } from '../../../i18n/index.ts';
import { useLocal } from '../../lib/local.ts';
import { layoutDefaults, normalizeLayout } from './picture-format.ts';
import { LayoutSettings } from './LayoutSettings.tsx';
import { inlineDefaults } from './markdown-inline.ts';
export const defaults = {
  ...inlineDefaults,
  ...layoutDefaults,
  toc: true,
  title: '目录',
  min: 1,
  max: 6,
  omit: true,
  number: false,
  fold: true,
  active: true,
  wikiToc: false,
  callout: true,
  diagram: true,
  embed: true,
  soft: false,
  list: true,
};
export type Options = typeof defaults;
export function useMarkdown() {
  const [value, save] = useLocal('markdown011', defaults);
  return [{ ...defaults, ...value, ...normalizeLayout(value) }, save] as const;
}
export function MarkdownSettings() {
  const [o, save] = useMarkdown();
  const names = {
    toc: '自动目录',
    omit: '忽略唯一一级标题',
    number: '显示章节编号',
    fold: '允许目录折叠',
    active: '高亮当前章节',
    wikiToc: '兼容 [[TOC]]（覆盖同名笔记链接）',
    highlight: '文字高亮',
    mentions: tr('editor.mentionChips'),
    mentionAvatars: tr('editor.mentionInitials'),
    subscript: '单波浪线表示下标（关闭时兼容删除线）',
    callout: '提示块',
    math: '数学公式',
    diagram: 'Mermaid 图表',
    embed: '笔记嵌入',
    comments: '阅读时隐藏 %% 注释',
    html: '常用安全格式标签',
    soft: '软换行显示为换行',
    list: 'Tab 调整列表层级',
  };
  return (
    <section className="dt-md-options">
      <p>{tr('editor.displaySettingsApplyImmediatelyNotesAndComments')}</p>
      <LayoutSettings options={o} change={(patch) => save({ ...o, ...patch })} />
      <label>
        {tr('editor.tableOfContentsTitle')}
        <input value={o.title} maxLength={32} onChange={(e) => save({ ...o, title: e.target.value })} />
      </label>
      <label>
        {tr('editor.headingLevelsH')}
        {o.min} – H{o.max}
        <span>
          {(['min', 'max'] as const).map((k) => (
            <input
              key={k}
              type="range"
              aria-label={k === 'min' ? tr('editor.firstLevel') : tr('editor.lastLevel')}
              min={1}
              max={6}
              value={o[k]}
              onChange={(e) => {
                const n = Number(e.target.value);
                save({
                  ...o,
                  min: k === 'min' ? n : Math.min(n, o.min),
                  max: k === 'max' ? n : Math.max(n, o.max),
                });
              }}
            />
          ))}
        </span>
      </label>
      {Object.entries(names).map(([key, label]) => {
        const k = key as keyof typeof names;
        return (
          <label key={key}>
            {uiLabel(label)}
            <button
              className="button"
              disabled={k === 'mentionAvatars' && !o.mentions}
              aria-pressed={o[k]}
              onClick={() => save({ ...o, [k]: !o[k] })}
            >
              {o[k] ? tr('editor.enable') : tr('files.close')}
            </button>
          </label>
        );
      })}
      <button className="button" onClick={() => save(defaults)}>
        {tr('editor.restoreMarkdownDefaults')}
      </button>
    </section>
  );
}
