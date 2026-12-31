import { platform as hostPlatform } from '../../../platform/index.ts';
import { EditorSelection, Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { isolateHistory } from '@codemirror/commands';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language';
import { copyRange, internalType, pasteText } from './markdown-clipboard.ts';
import { pastedAttachmentLink } from '../attachments/attachment-link.ts';

import { projectForCopy, type DocumentOptions } from './markdown-projection.ts';

const forcePlain = new WeakMap<EditorView, number>();

// 右键菜单走原生剪贴板事件，与键盘共用格式转换和附件逻辑。
export async function clipboardCommand(view: EditorView, action: 'cut' | 'copy' | 'paste' | 'plain') {
  if (view.state.readOnly && action !== 'copy') return;
  view.focus();
  if (action === 'plain') forcePlain.set(view, Date.now() + 1500);
  else forcePlain.delete(view);
  try {
    await hostPlatform.shell.editorClipboard(action === 'plain' ? 'paste' : action);
  } catch {
    forcePlain.delete(view);
    view.dom.ownerDocument.defaultView?.alert('系统剪贴板暂不可用，请重试');
  }
}

export function editorClipboard(
  live: () => boolean,
  note: () => [string | undefined, string],
  prefs: () => DocumentOptions,
) {
  function copy(event: ClipboardEvent, view: EditorView) {
    const { state } = view,
      data = event.clipboardData,
      cut = event.type === 'cut';
    if (!data || (cut && state.readOnly)) return false;
    const selected = state.selection.ranges.filter((r) => !r.empty);
    const ranges = selected.length
      ? selected
      : [...new Set(state.selection.ranges.map((r) => state.doc.lineAt(r.from).number))].map((n) =>
          state.doc.line(n),
        );
    const doc = state.doc.toString();
    const tree = syntaxTreeAvailable(state) ? syntaxTree(state) : markdownLanguage.parser.parse(doc);
    const plain = live();
    const options = prefs();
    const projection = projectForCopy(doc, tree, options);
    const text = ranges
      .map((r) => {
        const part = copyRange(doc, r.from, r.to, tree, options, projection);
        return plain ? part.plain : part.markdown;
      })
      .join('\n')
      .replace(/\n/g, state.lineBreak);
    data.clearData();
    data.setData('text/plain', text);
    if (!selected.length) data.setData('application/x-dotmorn-line', '1');
    if (!plain) {
      data.setData('text/markdown', text);
      data.setData(internalType, text);
    }
    event.preventDefault();
    if (cut)
      view.dispatch({
        changes: ranges.map((r) => ({
          from: r.from,
          to: selected.length ? r.to : Math.min(state.doc.length, r.to + 1),
        })),
        userEvent: 'delete.cut',
        scrollIntoView: true,
        annotations: isolateHistory.of('full'),
      });
    return true;
  }
  return EditorView.domEventHandlers({
    copy,
    cut: copy,
    keydown(event, view) {
      if (
        event.shiftKey &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'v'
      ) {
        event.preventDefault();
        void clipboardCommand(view, 'plain');
        return true;
      }
      return false;
    },
    paste(event, view) {
      const plain = (forcePlain.get(view) ?? 0) > Date.now();
      forcePlain.delete(view);
      const data = event.clipboardData;
      if (!data || view.state.readOnly || data.files.length) return false;
      const link = plain ? undefined : pastedAttachmentLink(data, ...note());
      const content = (link ?? pasteText(data, plain || live())).replace(/\r\n?/g, '\n');
      event.preventDefault();
      const lines = content.split('\n'),
        { state } = view;
      // 保留 CodeMirror 无选区复制整行、粘贴到当前行上方的行为。
      if (data.getData('application/x-dotmorn-line') === '1' && state.selection.ranges.every((r) => r.empty)) {
        const starts = [...new Set(state.selection.ranges.map((r) => state.doc.lineAt(r.from).from))];
        view.dispatch({
          changes: starts.map((from, i) => ({
            from,
            insert: Text.of([...(starts.length === lines.length ? [lines[i]] : lines), '']),
          })),
          userEvent: 'input.paste',
          scrollIntoView: true,
          annotations: isolateHistory.of('full'),
        });
        return true;
      }
      if (!content) return true;
      let i = 0;
      const changes =
        state.selection.ranges.length > 1 && state.selection.ranges.length === lines.length
          ? state.changeByRange((r) => {
              const insert = lines[i++];
              return {
                changes: { from: r.from, to: r.to, insert },
                range: EditorSelection.cursor(r.from + insert.length),
              };
            })
          : state.replaceSelection(Text.of(lines));
      view.dispatch(changes, {
        userEvent: 'input.paste',
        scrollIntoView: true,
        annotations: isolateHistory.of('full'),
      });
      return true;
    },
  });
}
