import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, Text } from '@codemirror/state';
import { selectNextOccurrence } from '@codemirror/search';
import {
  moveLineUp,
  moveLineDown,
  copyLineDown,
  deleteLine,
  isolateHistory,
  indentMore,
  indentLess,
} from '@codemirror/commands';
import { format, type FormatAction } from './editor-format.ts';
import { selectedFence } from './code-tools.ts';
import { Popup } from './Popup.tsx';
import { bindings, combo } from './Settings.tsx';
import FindWorker from './find-worker.ts?worker&inline';
import type { Hit, MatchOptions } from '../shared/writing.ts';

const commands: Record<string, (v: EditorView) => unknown> = {
  选中下一匹配: selectNextOccurrence,
  上移行: moveLineUp,
  下移行: moveLineDown,
  复制行: copyLineDown,
  删除行: deleteLine,
  '列选区 · 按所选首尾列': (v) => {
    const doc = v.state.doc,
      r = v.state.selection.main,
      a = doc.lineAt(r.from),
      b = doc.lineAt(r.to);
    const x = r.from - a.from,
      y = r.to - b.from;
    if (b.number - a.number > 3000) return;
    v.dispatch({
      selection: EditorSelection.create(
        Array.from({ length: b.number - a.number + 1 }, (_, i) => {
          const l = doc.line(a.number + i);
          return EditorSelection.range(Math.min(l.to, l.from + x), Math.min(l.to, l.from + y));
        }),
      ),
    });
  },
};
const slash: [string, FormatAction][] = [
  ['目录 toc','toc'],['静态目录','staticToc'],['公式 math','math'],['流程图 mermaid','diagram'],
  ['提示 tip','tip'],['警告 warning','warning'],['脚注 footnote','footnote'],['嵌入 embed','embed'],['注释 comment','comment'],
  ['引用 quote','quote'],['四级标题 h4',{heading:4}],['五级标题 h5',{heading:5}],['六级标题 h6',{heading:6}],
  ['一级标题 h1', { heading: 1 }],
  ['二级标题 h2', { heading: 2 }],
  ['三级标题 h3', { heading: 3 }],
  ['表格 table', 'table'],
  ['任务待办 task todo', 'task'],
  ['链接 link', 'link'],
  ['代码块 code', 'code-block'],
];
function slashAt(v: EditorView) {
  const s = v.state,
    r = s.selection.main;
  if (!r.empty || s.readOnly || v.composing || selectedFence(s)) return;
  const m = /(?:^|\s)\/([\p{L}\d]{0,15})$/u.exec(s.doc.sliceString(s.doc.lineAt(r.head).from, r.head));
  if (!m || syntaxTree(s).resolveInner(r.head, -1).name === 'InlineCode') return;
  const items = slash.filter(([l]) => l.includes(m[1].toLowerCase()));
  if (items.length) return { items, start: r.head - m[1].length - 1 };
}
function notify(v: EditorView, type: string) {
  v.dom.dispatchEvent(new CustomEvent('write-tool', { detail: type }));
}
export const writingPlugin = ViewPlugin.fromClass(
  class {
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet) notify(u.view, u.docChanged ? 'changed' : 'moved');
    }
  },
);
export function codeIndent(v: EditorView, out: boolean) {
  if (v.state.readOnly || !selectedFence(v.state)) return false;
  return out ? indentLess(v) : indentMore(v);
}

export function WritingTools({ v }: { v: EditorView }) {
  const owner = v.dom.ownerDocument,
    win = owner.defaultView!;
  const [mode, show] = useState(''),
    [tip, say] = useState(''),
    [loc, menu] = useState<{ x: number; y: number }>(),
    [hint, suggest] = useState<ReturnType<typeof slashAt> & { x: number; y: number }>(),
    [choice, choose] = useState(0);
  const [opts, set] = useState<MatchOptions>({
    query: '',
    replacement: '',
    exact: false,
    whole: false,
    regex: false,
  });
  const [scoped, scope] = useState(false),
    [revision, refresh] = useState(0),
    [hits, results] = useState<Hit[]>([]),
    [pos, mark] = useState(-1),
    [busy, wait] = useState(false),
    [ask, confirm] = useState(false);
  const area = useRef({ from: 0, to: 0 }),
    active = useRef<Worker | null>(null),
    box = useRef<HTMLInputElement>(null);
  const base = useRef(v.state.doc),
    focusScroll = useRef(0);
  const close = () => {
    win.cancelAnimationFrame(hintFrame.current);
    show('');
    suggest(undefined);
    menu(undefined);
    v.focus();
  };
  function focus() {
    const el = v.dom,
      enter = !el.classList.contains('writing-focus');
    if (enter) focusScroll.current = v.scrollDOM.scrollTop;
    el.classList.toggle('writing-focus', enter);
    v.requestMeasure();
    v.focus();
    if (!enter) win.requestAnimationFrame(() => (v.scrollDOM.scrollTop = focusScroll.current));
  }
  function open(type: string) {
    const r = v.state.selection.main;
    if (!mode || type === 'line' || mode === 'line') {
      area.current = { from: r.from, to: r.to };
      scope(false);
      set((o) => ({
        ...o,
        query:
          type === 'line'
            ? ''
            : !r.empty && r.to - r.from < 2000
              ? v.state.doc.sliceString(r.from, r.to).replace(/\n/g, '\\n')
              : o.query,
      }));
    }
    say('');
    show(type);
    suggest(undefined);
    win.requestAnimationFrame(() => box.current?.select());
  }
  function goto(index: number, stay = true) {
    if (!hits.length || base.current !== v.state.doc) return;
    const i = (index + hits.length) % hits.length,
      h = hits[i];
    mark(i);
    v.dispatch({ selection: { anchor: h.from, head: h.to }, scrollIntoView: true });
    if (!stay) v.focus();
  }
  function replace(all: boolean) {
    if (v.state.readOnly || !hits.length || base.current !== v.state.doc || busy) return;
    if (all && !ask) {
      confirm(true);
      return;
    }
    const targets = all ? hits : [hits[Math.max(0, pos)]];
    const changes = v.state.changes(targets.map((h) => ({ ...h, insert: Text.of(h.insert.split('\n')) })));
    if (scoped)
      area.current = { from: changes.mapPos(area.current.from, -1), to: changes.mapPos(area.current.to, 1) };
    v.dispatch({
      changes,
      selection: { anchor: changes.mapPos(targets[0].from, 1) },
      annotations: isolateHistory.of('full'),
      userEvent: 'input.replace',
      scrollIntoView: true,
    });
    confirm(false);
  }
  function stop() {
    active.current?.terminate();
    active.current = null;
    wait(false);
  }
  useEffect(() => {
    stop();
    confirm(false);
    results([]);
    mark(-1);
    say('');
    if (!mode || mode === 'line' || !opts.query) return;
    wait(true);
    const worker = new FindWorker();
    active.current = worker;
    const doc = v.state.doc;
    base.current = doc;
    const timer = win.setTimeout(
      () => worker.postMessage({ text: doc.toString(), options: opts, ...(scoped ? area.current : {}) }),
      110,
    );
    worker.onmessage = ({ data }) => {
      if (worker !== active.current || v.state.doc !== doc) return;
      stop();
      if (data.error) {
        say(data.error);
        return;
      }
      const hs: Hit[] = data.hits;
      results(hs);
      const at = v.state.selection.main.from;
      const i = Math.max(
        0,
        hs.findIndex((h) => h.from >= at),
      );
      mark(hs.length ? i : -1);
      if (hs.length) {
        const h = hs[i];
        v.dispatch({ selection: { anchor: h.from, head: h.to }, scrollIntoView: true });
      }
    };
    worker.onerror = () => {
      stop();
      say('搜索失败，请重试');
    };
    return () => {
      win.clearTimeout(timer);
      worker.terminate();
    };
  }, [mode, opts, scoped, revision, v]);
  function apply(item: FormatAction) {
    if (!hint || v.state.readOnly) return;
    v.dispatch({
      changes: { from: hint.start, to: v.state.selection.main.head, insert: '' },
      selection: { anchor: hint.start },
    });
    suggest(undefined);
    format(v, item);
  }
  const hintFrame = useRef(0);
  useLayoutEffect(() => () => win.cancelAnimationFrame(hintFrame.current), [win]);
  useLayoutEffect(() => {
    function event(e: Event) {
      const action = (e as CustomEvent).detail;
      if (action === 'focus') {
        focus();
        return;
      }
      if (action === 'find' || action === 'replace') {
        open(action);
        return;
      }
      if (action === 'changed' && mode) refresh((i) => i + 1);
      win.cancelAnimationFrame(hintFrame.current);
      hintFrame.current = win.requestAnimationFrame(() => {
        const h = action === 'changed' && !mode && v.hasFocus ? slashAt(v) : undefined;
        const point = h && v.coordsAtPos(h.start);
        suggest(
          h && point
            ? {
                ...h,
                x: Math.max(4, Math.min(point.left, win.innerWidth - 204)),
                y: point.bottom + 236 > win.innerHeight ? Math.max(46, point.top - 236) : point.bottom,
              }
            : undefined,
        );
        choose(0);
      });
    }
    function key(e: KeyboardEvent) {
      if (e.isComposing || v.composing || e.keyCode === 229) return;
      const k = combo(e),
        bindingsNow = bindings();
      const action = ['find', 'replace', 'line', 'nextHit', 'focus'].find((id) => k && k === bindingsNow[id]);
      if (action === 'focus') focus();
      else if (action === 'nextHit' || e.key === 'F3') {
        if (mode && hits.length) goto(pos + (e.shiftKey ? -1 : 1), false);
        else open('find');
      } else if (action) open(action);
      else if (hint && ['ArrowUp', 'ArrowDown'].includes(e.key))
        choose((choice + (e.key === 'ArrowDown' ? 1 : -1) + hint.items.length) % hint.items.length);
      else if (hint && e.key === 'Enter') apply(hint.items[choice][1]);
      else if (e.key === 'Escape' && (mode || hint)) close();
      else if (e.key === 'Escape' && v.dom.classList.contains('writing-focus')) focus();
      else if ((e.ctrlKey || e.metaKey) && ['=', '+', '-', '0'].includes(e.key)) {
        const s = v.dom.style;
        if (e.key === '0') s.removeProperty('--note-font-size');
        else
          s.setProperty(
            '--note-font-size',
            Math.max(
              10,
              Math.min(
                44,
                parseFloat(win.getComputedStyle(v.contentDOM).fontSize) + (e.key === '-' ? -1 : 1),
              ),
            ) + 'px',
          );
      } else if (['Ctrl+F', 'Ctrl+H', 'Ctrl+G', 'Ctrl+Alt+G'].includes(k)) {
        e.stopPropagation();
        return;
      } else return;
      e.preventDefault();
      e.stopPropagation();
    }
    function context(e: MouseEvent) {
      const p = v.posAtCoords({ x: e.clientX, y: e.clientY });
      if (p == null) return;
      e.preventDefault();
      const r = v.state.selection.main;
      if (p < r.from || p > r.to) v.dispatch({ selection: { anchor: p } });
      menu({ x: e.clientX, y: e.clientY });
    }
    const hide = () => suggest(undefined);
    v.dom.addEventListener('write-tool', event);
    v.dom.addEventListener('keydown', key, true);
    v.dom.addEventListener('contextmenu', context);
    v.contentDOM.addEventListener('blur', hide);
    return () => {
      v.dom.removeEventListener('write-tool', event);
      v.dom.removeEventListener('keydown', key, true);
      v.dom.removeEventListener('contextmenu', context);
      v.contentDOM.removeEventListener('blur', hide);
    };
  });
  async function clipboard(kind: string) {
    const { doc, selection, readOnly } = v.state,
      r = selection.main;
    if (readOnly && kind !== 'copy') return;
    try {
      let input = '';
      if (kind === 'paste') input = (await window.desktop.readPasteText()).replace(/\r\n?/g, '\n');
      else await window.desktop.copyCode(v.state.sliceDoc(r.from, r.to));
      if (kind !== 'copy' && doc === v.state.doc && selection.eq(v.state.selection) && !v.state.readOnly)
        v.dispatch(v.state.replaceSelection(Text.of(input.split('\n'))));
      v.focus();
    } catch {
      win.alert('系统剪贴板暂不可用，请使用键盘快捷键');
    }
  }
  const disabled = v.state.readOnly;
  const enter = () => {
    if (mode !== 'line') return goto(pos + 1);
    const n = Number(opts.query);
    if (!/^[1-9]\d*$/.test(opts.query) || n > v.state.doc.lines) {
      say('行号应在 1 至 ' + v.state.doc.lines + ' 之间');
      return;
    }
    v.dispatch({ selection: { anchor: v.state.doc.line(n).from }, scrollIntoView: true });
    close();
  };
  return (
    <>
      {mode && (
        <div
          className="write-find"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            e.stopPropagation();
            if (e.key === 'Escape') close();
            if (e.key === 'Enter' || e.key === 'F3') {
              e.preventDefault();
              if (e.shiftKey) goto(pos - 1);
              else enter();
            }
            if (e.ctrlKey && e.key.toLowerCase() === 'h') {
              e.preventDefault();
              open('replace');
            }
          }}
        >
          <input
            ref={box}
            aria-label={mode === 'line' ? '跳转行号' : '文内查找'}
            placeholder={mode === 'line' ? '输入行号' : '查找 · \\n 匹配换行'}
            value={opts.query}
            onChange={(e) => set({ ...opts, query: e.target.value })}
          />
          {mode === 'line' ? (
            <button onClick={enter}>跳转</button>
          ) : (
            <>
              {(
                [
                  ['exact', '区分大小写'],
                  ['whole', '全字'],
                  ['regex', '正则'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} aria-pressed={opts[k]} onClick={() => set({ ...opts, [k]: !opts[k] })}>
                  {l}
                </button>
              ))}
              <button
                disabled={area.current.from === area.current.to}
                aria-pressed={scoped}
                onClick={() => scope(!scoped)}
              >
                仅选区
              </button>
              <span>
                {pos + 1} / {hits.length}
              </span>
              <button disabled={!hits.length} aria-label="上一个匹配" onClick={() => goto(pos - 1)}>
                ↑
              </button>
              <button disabled={!hits.length} aria-label="下一个匹配" onClick={() => goto(pos + 1)}>
                ↓
              </button>
              <button
                disabled={disabled}
                aria-pressed={mode === 'replace'}
                onClick={() => show(mode === 'replace' ? 'find' : 'replace')}
              >
                替换
              </button>
              {busy && (
                <button
                  onClick={() => {
                    stop();
                    say('已停止');
                  }}
                >
                  停止
                </button>
              )}
              {mode === 'replace' && (
                <>
                  <input
                    aria-label="替换为"
                    placeholder="替换为"
                    value={opts.replacement}
                    onChange={(e) => set({ ...opts, replacement: e.target.value })}
                  />
                  <button disabled={disabled || !hits.length} onClick={() => replace(false)}>
                    替换当前
                  </button>
                  <button disabled={disabled || !hits.length} onClick={() => replace(true)}>
                    {ask ? '确认替换 ' + hits.length + ' 处' : '全部替换'}
                  </button>
                  {ask && <button onClick={() => confirm(false)}>取消</button>}
                </>
              )}
            </>
          )}
          {tip && <span role="status">{tip}</span>}
          <button aria-label="关闭文内查找" onClick={close}>
            ×
          </button>
        </div>
      )}
      {loc && (
        <Popup {...loc} title="编辑操作" owner={owner} dismiss={() => menu(undefined)}>
          <button disabled={disabled} onClick={() => clipboard('cut')}>
            剪切
          </button>
          <button onClick={() => clipboard('copy')}>复制</button>
          <button disabled={disabled} onClick={() => clipboard('paste')}>
            粘贴为纯文本
          </button>
          <button disabled={disabled} onClick={() => format(v, 'link')}>
            插入链接
          </button>
          <button
            disabled={disabled || !selectedFence(v.state)}
            onClick={() => v.dom.dispatchEvent(new CustomEvent('code-action', { detail: 'format' }))}
          >
            格式化代码
          </button>
          <button onClick={() => open('find')}>文内查找</button>
          <button onClick={focus}>切换专注写作</button>
          <hr />
          {Object.entries(commands).map(([name, fn]) => (
            <button
              disabled={disabled}
              key={name}
              onClick={() => {
                fn(v);
                v.focus();
              }}
            >
              {name}
            </button>
          ))}
        </Popup>
      )}
      {hint && (
        <div className="file-context-menu slash-menu" style={{ left: hint.x, top: hint.y }}>
          {hint.items.map(([name, action], i) => (
            <button
              key={name}
              aria-pressed={choice === i}
              onMouseDown={(e) => {
                e.preventDefault();
                apply(action);
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
