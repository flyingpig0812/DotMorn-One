import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Text } from '@codemirror/state';
import { clipboardCommand } from './editor-clipboard.ts';
import { isolateHistory } from '@codemirror/commands';
import { format, type FormatAction } from './editor-format.ts';
import { bindings, combo } from '../settings/keyboard-shortcuts.ts';
import FindWorker from '../search/find-worker.ts?worker&inline';
import type { Hit, MatchOptions } from '../../../shared/writing.ts';
import { slashAt, type WritingToolsProps } from './writingCommands.ts';

export function useWritingTools(props: WritingToolsProps) {
  const { v } = props;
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
              Math.min(44, parseFloat(win.getComputedStyle(v.contentDOM).fontSize) + (e.key === '-' ? -1 : 1)),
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
  const clipboard = (kind: 'copy' | 'cut' | 'paste' | 'plain') => clipboardCommand(v, kind);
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
  return {
    loc,
    owner,
    menu,
    disabled,
    clipboard,
    open,
    focus,
    hint,
    choice,
    apply,
    mode,
    close,
    goto,
    pos,
    enter,
    box,
    opts,
    set,
    area,
    scoped,
    scope,
    hits,
    show,
    busy,
    stop,
    say,
    replace,
    ask,
    confirm,
    tip,
  };
}
export type WritingToolsModel = ReturnType<typeof useWritingTools>;
