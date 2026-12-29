import { tr } from '../../i18n/index.ts';
import { useRef, useEffect, type ReactNode } from 'react';
export function ConfirmDialog({
  children,
  cancel,
  accept,
}: {
  children: ReactNode;
  cancel: () => void;
  accept: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="pref-confirm"
      ref={ref}
      aria-label={tr('common.confirmAction')}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={cancel}
    >
      <p>{children}</p>
      <div className="modal-actions">
        <button className="button" onClick={cancel}>
          {tr('common.cancel')}
        </button>
        <button className="button primary" onClick={accept}>
          {tr('common.confirm')}
        </button>
      </div>
    </dialog>
  );
}
