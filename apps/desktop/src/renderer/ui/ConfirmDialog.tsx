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
      aria-label="确认操作"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={cancel}
    >
      <p>{children}</p>
      <div className="modal-actions">
        <button className="button" onClick={cancel}>
          取消
        </button>
        <button className="button primary" onClick={accept}>
          确认
        </button>
      </div>
    </dialog>
  );
}
