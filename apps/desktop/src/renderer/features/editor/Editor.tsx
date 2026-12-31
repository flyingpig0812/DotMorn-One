import { tr } from '../../../i18n/index.ts';
import { displayLocale } from '../../../i18n/format.ts';
import './markdown011.css';
import { editorClipboard } from './editor-clipboard.ts';
import { liveBlocks } from './live-blocks.tsx';
import { useMarkdown } from './MarkdownSettings.tsx';
import { activeStyles, listIndent } from './format-state.ts';
import { format, type FormatAction } from './editor-format.ts';
export { format };
import { WritingTools, writingPlugin, codeIndent } from './WritingTools.tsx';
import { useLayoutEffect, useRef, useState } from 'react';
import { basicSetup, EditorView } from 'codemirror';
import { historyField } from '@codemirror/commands';
import { editTable } from './markdown-tools.ts';
import { useLocal } from '../../lib/local.ts';
import { keymap } from '@codemirror/view';
import { Prec, Compartment, EditorState, Transaction } from '@codemirror/state';
import { navigationTrace, type LineJump } from '../workspace/navigation.ts';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import type { NoteChoice } from '../../../shared/contracts.ts';
import { wikiCompletion } from './wiki-completion.ts';
import { PictureDialog } from './PictureDialog.tsx';
import type { PictureEdit } from './live-picture.ts';
import { livePreview } from './live-preview.ts';
import { codeTools } from './code-tools.ts';

const editing = new Compartment();
const ink = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--text)', fontWeight: '700' },
  { tag: [tags.link, tags.url], color: 'var(--accent)', textDecoration: 'underline' },
  { tag: tags.keyword, color: 'var(--markup-keyword)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--markup-string)' },
  { tag: [tags.number, tags.bool], color: 'var(--markup-number)' },
  { tag: [tags.comment, tags.meta], color: 'var(--muted)' },

  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
]);

export function lockEditor(view: EditorView | null, locked: boolean) {
  view?.dispatch({
    effects: editing.reconfigure([EditorState.readOnly.of(locked), EditorView.editable.of(!locked)]),
  });
}

// 保留切换工作区所需的 CodeMirror 状态，避免保存旧视图和它绑定的事件处理器。
export function captureEditor(view: EditorView) {
  return {
    selection: view.state.selection,
    history: view.state.field(historyField),
    scroll: view.scrollDOM.scrollTop,
  };
}

export function Editor({
  location,
  initial,
  resume,
  selection,
  hidden,
  live,
  choices,
  onChange,
  onReady,
  openLink,
  onAttachments,
  loadImage,
  jump,
}: {
  jump?: LineJump;
  location: [root: string | undefined, path: string];
  initial: string;
  resume?: ReturnType<typeof captureEditor>;
  selection?: { anchor: number; head: number };
  hidden: boolean;
  live: boolean;
  choices: NoteChoice[];
  onChange: (text: string) => void;
  onReady: (view: EditorView | null, owner: EditorView) => void;
  openLink: (kind: string, target: string) => void;
  onAttachments: (files: File[], editor: EditorView, dropPosition?: number) => void;
  loadImage: (href: string) => Promise<string | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const preview = useRef(new Compartment());
  const controls = useRef(new Compartment());
  const locale = displayLocale();
  const tableKey = JSON.stringify(location);
  const currentNote = useRef(location);
  currentNote.current = location;
  const liveMode = useRef(live);
  liveMode.current = live;
  const wrap = useLocal('wrap', true)[0],
    numbers = useLocal('numbers', true)[0];
  const wrapping = useRef(new Compartment());
  const [picture, editPicture] = useState<PictureEdit>();
  const [tools, setTools] = useState<EditorView | null>(null);
  const [md] = useMarkdown(),
    prefs = useRef(md);
  prefs.current = md;
  const options = useRef({ initial, choices, onChange, onReady, openLink, onAttachments, loadImage });
  options.current = { initial, choices, onChange, onReady, openLink, onAttachments, loadImage };

  useLayoutEffect(() => {
    const { initial } = options.current;
    // CodeMirror 将 CRLF 视为一个字符。旧草稿中的偏移量也须落在编辑文档内。
    const end = selection ? initial.replaceAll('\r\n', '\n').length : 0;
    const restored = selection
      ? { anchor: Math.min(end, selection.anchor), head: Math.min(end, selection.head) }
      : undefined;
    const view = new EditorView({
      parent: host.current!,
      root: host.current!.ownerDocument,
      state: EditorState.create({
        doc: initial.includes('\r\n') ? initial.replace(/\r?\n/g, '\r\n') : initial,
        selection: resume?.selection ?? restored,
        extensions: [
          EditorView.domEventHandlers({
            compositionstart(_event, view) {
              view.contentDOM.dataset.composing = 'true';
            },
            compositionend(_event, view) {
              delete view.contentDOM.dataset.composing;
            },
            paste(event, view) {
              const files = Array.from(event.clipboardData?.files ?? []);
              if (!files.length || view.state.readOnly) return false;
              event.preventDefault();
              options.current.onAttachments(files, view);
              return true;
            },
            dragover(event, view) {
              if (view.state.readOnly || !event.dataTransfer?.types.includes('Files')) return false;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
              return true;
            },
            drop(event, view) {
              const files = Array.from(event.dataTransfer?.files ?? []);
              if (!files.length || view.state.readOnly) return false;
              event.preventDefault();
              const position = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
              options.current.onAttachments(files, view, position ?? undefined);
              return true;
            },
          }),
          editorClipboard(
            () => liveMode.current,
            () => currentNote.current,
            () => prefs.current,
          ),
          basicSetup,
          Prec.highest(
            keymap.of(
              (
                [
                  ['Mod-b', 'bold'],
                  ['Mod-i', 'italic'],
                  ['Mod-u', 'underline'],
                  ['Mod-Shift-h', 'highlight'],
                  ['Mod-Shift-s', 'strike'],
                  ['Mod-Shift-t', 'toc'],
                  ['Mod-\\', 'clear'],
                  ...[1, 2, 3, 4, 5, 6].map((heading) => ['Mod-Alt-' + heading, { heading }]),
                ] as [string, FormatAction][]
              ).map(([key, action]) => ({
                key,
                run: (v) => {
                  if (v.composing) return false;
                  format(v, action);
                  return true;
                },
              })),
            ),
          ),
          resume ? historyField.init(() => resume.history) : [],
          editing.of([]),
          markdown({ base: markdownLanguage }),
          controls.current.of([]),
          writingPlugin,
          preview.current.of([]),
          wikiCompletion(() => options.current.choices),
          syntaxHighlighting(ink),
          Prec.highest(
            keymap.of([
              {
                key: 'Tab',
                run: (v) =>
                  editTable(v, 'next') || codeIndent(v, false) || (prefs.current.list && listIndent(v, false)),
              },
              {
                key: 'Shift-Tab',
                run: (v) =>
                  editTable(v, 'prev') || codeIndent(v, true) || (prefs.current.list && listIndent(v, true)),
              },
            ]),
          ),
          wrapping.current.of([]),
          EditorState.lineSeparator.of(initial.includes('\r\n') ? '\r\n' : '\n'),
          // 粘贴时只统一新片段的换行，已有正文保持原样。避免在 CRLF 文件里插入孤立 LF。
          EditorView.clipboardInputFilter.of((text, state) => text.replace(/\r\n?|\n/g, state.lineBreak)),
          EditorView.updateListener.of((update) => {
            if (update.selectionSet || update.focusChanged || update.docChanged) {
              const parent = update.view.dom.closest('.document')?.previousElementSibling;
              if (parent?.matches('.editor-toolbar')) {
                const active = activeStyles(update.state);
                parent
                  .querySelectorAll('[data-style]')
                  .forEach((b) =>
                    b.setAttribute('aria-pressed', String(active.includes(b.getAttribute('data-style')!))),
                  );
              }
            }
            if (update.docChanged) {
              navigationTrace('edit', {
                input: update.transactions.some((t) => t.isUserEvent('input')),
                deletion: update.transactions.some((t) => t.isUserEvent('delete')),
                composing: update.view.composing,
                focused: update.view.hasFocus,
              });
              if (editor.current === update.view) options.current.onChange(update.state.sliceDoc());
            }
          }),
        ],
      }),
    });
    if (resume) view.scrollDOM.scrollTop = resume.scroll;
    else if (selection) view.dispatch({ scrollIntoView: true });
    editor.current = view;
    setTools(view);
    options.current.onReady(view, view);
    return () => {
      editor.current = null;
      options.current.onReady(null, view);
      view.destroy();
    };
  }, []);

  useLayoutEffect(() => {
    editor.current?.dispatch({
      effects: preview.current.reconfigure(
        live
          ? [
              liveBlocks(
                tableKey,
                md,
                () => options.current.choices,
                (kind, value) => options.current.openLink(kind, value),
              ),
              livePreview(
                (kind, target) => options.current.openLink(kind, target),
                (href) => options.current.loadImage(href),
                tableKey,
                md,
                editPicture,
              ),
            ]
          : [],
      ),
    });
  }, [live, tableKey, JSON.stringify(md), locale]);

  // Reconfigure the translated controls without replacing the document, selection or history.
  useLayoutEffect(() => {
    editor.current?.dispatch({
      effects: controls.current.reconfigure([
        codeTools(),
        EditorView.contentAttributes.of({ 'aria-label': tr('editor.markdownEditor') }),
      ]),
    });
  }, [locale]);

  useLayoutEffect(() => {
    editor.current?.dispatch({ effects: wrapping.current.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);
  useLayoutEffect(() => {
    const view = editor.current;
    if (!jump || hidden || !view) return;
    const documentAtRequest = view.state.doc;
    const navigate = () => {
      if (
        !jump.take() ||
        editor.current !== view ||
        !view.dom.isConnected ||
        view.state.doc !== documentAtRequest
      )
        return;
      goToLine(view, jump.line);
    };
    // Never move the IME's composing selection. A real edit during composition
    // takes precedence over the older request.
    if (!view.composing && !view.contentDOM.dataset.composing) {
      navigate();
      return;
    }
    let frame: number | undefined;
    const done = () => {
      frame = requestAnimationFrame(navigate);
    };
    view.contentDOM.addEventListener('compositionend', done, { once: true });
    return () => {
      view.contentDOM.removeEventListener('compositionend', done);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [jump, hidden]);

  return (
    <div
      data-density={md.paragraphSpacing}
      data-stack={md.stackImages}
      data-numbers={numbers}
      className={'editor-host' + (live ? ' live' : '')}
      hidden={hidden}
      ref={host}
    >
      {tools && !hidden && <WritingTools v={tools} />}
      {picture && <PictureDialog edit={picture} options={md} close={() => editPicture(undefined)} />}
    </div>
  );
}

export function goToLine(view: EditorView, lineNumber: number) {
  if (
    !Number.isFinite(lineNumber) ||
    !view.dom.isConnected ||
    view.composing ||
    view.contentDOM.dataset.composing
  )
    return;
  const before = view.state.doc;
  const line = before.line(Math.max(1, Math.min(Math.trunc(lineNumber), before.lines)));
  view.dispatch({
    selection: { anchor: line.from },
    effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    annotations: Transaction.addToHistory.of(false),
    userEvent: 'select.search',
  });
  view.focus();
  navigationTrace('select', { changed: view.state.doc !== before, focused: view.hasFocus });
}
