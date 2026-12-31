import { useEffect, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import { tr } from '../../../i18n/index.ts';
import { applyIndentation, previewIndentation } from './layout-repair.ts';
import './picture-layout.css';

export function LayoutRepair({
  view,
  blocked,
  close,
}: {
  view: EditorView;
  blocked: boolean;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [review] = useState(() => previewIndentation(view));
  const [changed, warn] = useState(false);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  const stale = changed || view.state.doc !== review.source;
  return (
    <dialog
      ref={dialog}
      className="dt-layout-dialog dt-layout-review"
      aria-label={tr('editor.correctLayout')}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={close}
    >
      <h2>{tr('editor.correctLayout')}</h2>
      <p>{review.fixes.length ? tr('editor.previewHelp') : tr('editor.noLayoutFix')}</p>
      <div className="dt-layout-diff">
        {review.fixes.map((fix) => (
          <section key={fix.line}>
            <strong>
              {tr('editor.fixLine')} {fix.line}
            </strong>
            <div>
              <span>{tr('editor.beforeLayout')}</span>
              <code>{fix.before}</code>
            </div>
            <div>
              <span>{tr('editor.afterLayout')}</span>
              <code>
                <ins>{'·'.repeat(fix.spaces)}</ins>
                {fix.before}
              </code>
            </div>
          </section>
        ))}
      </div>
      {stale && <p role="alert">{tr('editor.outdatedLayout')}</p>}
      <div className="dt-layout-actions">
        <button className="button" onClick={close}>
          {review.fixes.length ? tr('common.cancel') : tr('files.close')}
        </button>
        {!!review.fixes.length && (
          <button
            className="button primary"
            disabled={stale || blocked}
            onClick={() => {
              if (!applyIndentation(view, review)) return warn(true);
              close();
              view.focus();
            }}
          >
            {tr('editor.applyFix')}
          </button>
        )}
      </div>
    </dialog>
  );
}
