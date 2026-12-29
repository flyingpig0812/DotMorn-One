import { uiLabel } from '../../i18n/index.ts';
import { useRef, useState, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';
export function Choice({
  title,
  value,
  options,
  change,
  disabled,
}: {
  title: string;
  value: string;
  options: Record<string, string>;
  change: (v: string) => void;
  disabled?: boolean;
}) {
  const [open, toggle] = useState(false),
    ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [open]);
  return (
    <div
      className="dt-choice"
      ref={ref}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          toggle(false);
          ref.current?.querySelector('button')?.focus();
        }
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
          e.preventDefault();
          toggle(true);
          requestAnimationFrame(() => {
            const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role=option]') ?? []);
            const i = items.indexOf(document.activeElement as HTMLButtonElement);
            items[(i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
          });
        }
      }}
    >
      <button
        type="button"
        disabled={disabled}
        className="button"
        aria-label={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {uiLabel(options[value])}
        <ChevronDown size={15} />
      </button>
      {open && (
        <div role="listbox" aria-label={title}>
          {Object.entries(options).map(([k, label]) => (
            <button
              type="button"
              role="option"
              key={k}
              aria-selected={k === value}
              onClick={() => {
                toggle(false);
                change(k);
                ref.current?.querySelector('button')?.focus();
              }}
            >
              {uiLabel(label)}
              {value === k && <Check size={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
