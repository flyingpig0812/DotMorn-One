import { isolateHistory } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import { analyzeLayout } from './markdown-layout.ts';

export function previewIndentation(view: EditorView) {
  const source = view.state.doc;
  return { source, fixes: analyzeLayout(source.toString()).fixes };
}

/** One transaction against the document that was previewed. Existing CRLF and all other bytes stay untouched. */
export function applyIndentation(view: EditorView, preview: ReturnType<typeof previewIndentation>) {
  if (
    !view.dom.isConnected ||
    view.state.readOnly ||
    view.state.doc !== preview.source ||
    view.composing ||
    view.contentDOM.dataset.composing ||
    !preview.fixes.length
  )
    return false;
  view.dispatch({
    changes: preview.fixes.map((fix) => ({ from: fix.at, insert: ' '.repeat(fix.spaces) })),
    annotations: isolateHistory.of('full'),
    userEvent: 'input.layout',
  });
  return true;
}
