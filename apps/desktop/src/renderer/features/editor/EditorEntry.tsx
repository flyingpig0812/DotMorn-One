import { tr } from '../../../i18n/index.ts';
import { Suspense, type ComponentProps } from 'react';
import { loadFeature } from '../../lib/lazy-load.ts';

type Runtime = typeof import('./Editor.tsx');
let ready: Runtime | undefined;

// The empty library, task list and settings do not need CodeMirror. Both
// editor groups share a single lazy chunk and its undo/selection commands.
const View = loadFeature(async () => {
  ready = await import('./Editor.tsx');
  return { default: ready.Editor };
});

export function Editor(props: ComponentProps<Runtime['Editor']>) {
  return (
    <Suspense
      fallback={
        props.hidden ? null : (
          <div className="editor-loading" role="status">
            {tr('editor.openingNote')}
          </div>
        )
      }
    >
      <View {...props} />
    </Suspense>
  );
}

// These commands only operate on a view created by the loaded module.
// lockEditor also runs before the first note and after the last one closes.
function active(): Runtime {
  if (!ready) throw Error('编辑器尚未加载完成');
  return ready;
}
export const lockEditor: Runtime['lockEditor'] = (view, value) => {
  if (view) active().lockEditor(view, value);
};
export const captureEditor: Runtime['captureEditor'] = (view) => active().captureEditor(view);
export const goToLine: Runtime['goToLine'] = (view, line) => active().goToLine(view, line);
export const format: Runtime['format'] = (view, action) => active().format(view, action);
