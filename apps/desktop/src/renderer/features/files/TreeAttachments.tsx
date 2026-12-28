import { useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronRight, ListFilter, Paperclip } from 'lucide-react';
import {
  changeTreeFilter,
  defaultTreeFilter,
  normalizeTreeFilter,
  treeTypeLabels,
  treeTypes,
} from '../../../shared/tree-attachments.ts';
import { useLocal } from '../../lib/local.ts';
import { Popup } from '../../ui/Popup.tsx';

export function useTreeAttachments(root: string) {
  const [stored, save] = useLocal('tree-attachments:' + root, defaultTreeFilter);
  const filter = normalizeTreeFilter(stored);
  function change(action: Parameters<typeof changeTreeFilter>[1]) {
    save(changeTreeFilter(filter, action));
  }
  return { filter, change };
}

type Controls = ReturnType<typeof useTreeAttachments>;

function AttachmentChoices({ filter, change }: Controls) {
  return (
    <div className="tree-attachment-options" onClick={(event) => event.stopPropagation()}>
      <div className="tree-attachment-heading">
        <strong>附件类型</strong>
        <span aria-live="polite">{filter.types.length} 项</span>
        <button type="button" role="menuitem" onClick={() => change('all')}>
          全选
        </button>
        <button type="button" role="menuitem" onClick={() => change('clear')}>
          清空
        </button>
      </div>
      <hr />
      {treeTypes.map((type) => (
        <button
          type="button"
          key={type}
          role="menuitemcheckbox"
          aria-checked={filter.types.includes(type)}
          onClick={() => change(type)}
        >
          <span className="tree-type-check" aria-hidden="true">
            <Check />
          </span>
          {treeTypeLabels[type]}
        </button>
      ))}
    </div>
  );
}

export function AttachmentToggle({ root }: { root?: string }) {
  const controls = useTreeAttachments(root ?? '');
  const { enabled, types } = controls.filter;
  const [point, setPoint] = useState<{ x: number; y: number }>();
  const summary = types.length === treeTypes.length ? '全部类型' : types.map((t) => treeTypeLabels[t]).join('、');
  const title =
    (enabled ? '隐藏附件（已显示：' + summary + '）' : '显示附件（' + (summary || '全部类型') + '）') +
    '\n右键选择附件类型';
  return (
    <>
      <button
        type="button"
        className="icon-button tree-attachment-toggle"
        disabled={!root}
        title={title}
        aria-label="显示附件"
        aria-pressed={enabled}
        aria-haspopup="menu"
        aria-expanded={!!point}
        onClick={() => controls.change('toggle')}
        onContextMenu={(event) => {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          setPoint({ x: rect.left, y: rect.bottom });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          setPoint({ x: rect.left, y: rect.bottom });
        }}
      >
        <Paperclip size={17} />
      </button>
      {point && (
        <Popup {...point} title="附件类型" dismiss={() => setPoint(undefined)}>
          <AttachmentChoices {...controls} />
        </Popup>
      )}
    </>
  );
}

export function AttachmentMenu({ root }: { root: string }) {
  const controls = useTreeAttachments(root);
  const { enabled, types } = controls.filter;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!,
      menu = panel.current!;
    const parent = button.closest<HTMLElement>('[role="menu"]')!;
    function position() {
      const rect = parent.getBoundingClientRect();
      const x = rect.right + menu.offsetWidth + 6 <= window.innerWidth ? rect.right : rect.left - menu.offsetWidth;
      const y = button.getBoundingClientRect().top - 5;
      menu.style.left = Math.max(6, x) + 'px';
      menu.style.top = Math.max(44, Math.min(y, window.innerHeight - menu.offsetHeight - 6)) + 'px';
    }
    position();
    menu.focus({ preventScroll: true });
    parent.addEventListener('scroll', position);
    return () => parent.removeEventListener('scroll', position);
  }, [open]);

  return (
    <>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={enabled}
        onClick={(e) => {
          e.stopPropagation();
          controls.change('toggle');
          setOpen(false);
        }}
      >
        <Check style={{ visibility: enabled ? 'visible' : 'hidden' }} />
        显示附件
      </button>
      <button
        type="button"
        role="menuitem"
        ref={trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="附件类型"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <ListFilter />
        附件类型<span className="tree-type-count">{types.length}</span>
        <ChevronRight />
      </button>
      {open && (
        <div
          className="file-context-menu"
          ref={panel}
          role="menu"
          aria-label="附件类型"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            trigger.current?.focus({ preventScroll: true });
          }}
        >
          <AttachmentChoices {...controls} />
        </div>
      )}
    </>
  );
}
