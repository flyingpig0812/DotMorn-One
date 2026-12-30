import { uiLabel } from '../../i18n/index.ts';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Popup({
  x,
  y,
  title,
  kind,
  dismiss,
  children,
  owner = document,
  trigger,
}: {
  owner?: Document;
  x: number;
  y: number;
  title: string;
  kind?: 'recent' | 'tab' | 'rail';
  trigger?: HTMLElement;
  dismiss: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(dismiss);
  close.current = dismiss;
  useLayoutEffect(() => {
    const node = ref.current!,
      win = owner.defaultView!;
    const previous = owner.activeElement as HTMLElement | null;
    node.style.left = Math.max(6, Math.min(x, win.innerWidth - node.offsetWidth - 6)) + 'px';
    node.style.top = Math.max(44, Math.min(y, win.innerHeight - node.offsetHeight - 6)) + 'px';
    const first = trigger && node.querySelector<HTMLButtonElement>('button:enabled');
    (first || node).focus({ preventScroll: true });
    function outside(e: Event) {
      if (!node.contains(e.target as Node) && !trigger?.contains(e.target as Node)) close.current();
    }
    const hide = () => close.current();
    owner.addEventListener('pointerdown', outside, true);
    win.addEventListener('blur', hide);
    win.addEventListener('resize', hide);
    return () => {
      if (node.contains(owner.activeElement)) previous?.focus?.({ preventScroll: true });
      owner.removeEventListener('pointerdown', outside, true);
      win.removeEventListener('blur', hide);
      win.removeEventListener('resize', hide);
    };
  }, [x, y, owner, trigger]);
  return createPortal(
    <div
      className="file-context-menu"
      data-kind={kind}
      ref={ref}
      role="menu"
      tabIndex={-1}
      aria-label={uiLabel(title)}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        if ((e.target as Element).closest('button')) dismiss();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || e.key === 'Tab') dismiss();
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          e.preventDefault();
          const scope = (e.target as Element).closest<HTMLElement>('[role=menu]') ?? ref.current!;
          const items = [...scope.querySelectorAll<HTMLButtonElement>('button:enabled')].filter(
            (item) => item.closest('[role=menu]') === scope,
          );
          const i = items.indexOf(owner.activeElement as HTMLButtonElement);
          const next =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? items.length - 1
                : e.key === 'ArrowDown'
                  ? (i + 1) % items.length
                  : (i <= 0 ? items.length : i) - 1;
          items[next]?.focus();
        }
      }}
    >
      {children}
    </div>,
    owner.body,
  );
}
