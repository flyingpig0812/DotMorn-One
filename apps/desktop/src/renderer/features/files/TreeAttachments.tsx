import { tr, uiLabel } from '../../../i18n/index.ts';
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
        <strong>{tr('files.attachmentType')}</strong>
        <span aria-live="polite">{filter.types.length} {tr('editor.items')}</span>
        <button type="button" role="menuitem" onClick={() => change('all')}>
          {tr('files.selectAll')}
        </button>
        <button type="button" role="menuitem" onClick={() => change('clear')}>
          {tr('files.clear')}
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
          {uiLabel(treeTypeLabels[type])}
        </button>
      ))}
    </div>
  );
}

export function AttachmentToggle({ root }: { root?: string }) {
  const controls = useTreeAttachments(root ?? '');
  const { enabled, types } = controls.filter;
  const [point, setPoint] = useState<{ x: number; y: number }>();
  const summary = !types.length || types.length === treeTypes.length
    ? tr('files.allTypes')
    : types.map((t) => uiLabel(treeTypeLabels[t])).join(', ');
  const title = tr(enabled ? 'interfaceText.hideFiles' : 'interfaceText.showFiles', { types: summary });
  return (
    <>
      <button
        type="button"
        className="icon-button tree-attachment-toggle"
        disabled={!root}
        title={title}
        aria-label={tr('files.showAttachments2')}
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
        <Popup {...point} title={tr('files.attachmentType')} dismiss={() => setPoint(undefined)}>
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
        {tr('files.showAttachments2')}
      </button>
      <button
        type="button"
        role="menuitem"
        ref={trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tr('files.attachmentType')}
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
        {tr('files.attachmentType')}<span className="tree-type-count">{types.length}</span>
        <ChevronRight />
      </button>
      {open && (
        <div
          className="file-context-menu"
          ref={panel}
          role="menu"
          aria-label={tr('files.attachmentType')}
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
