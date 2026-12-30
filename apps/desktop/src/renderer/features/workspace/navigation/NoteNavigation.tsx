import { ChevronDown, ChevronRight, Ellipsis } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { tr } from '../../../../i18n/index.ts';
import { cleanLayout, initialLayout, withPins } from '../../../../shared/preferences.ts';
import type { RailId } from '../../../../shared/note-rail.ts';
import type { WorkTab } from '../../../../shared/workbench.ts';
import { useLocal } from '../../../lib/local.ts';
import { actionTitle, activeTool, icons, label, type NoteActions } from './navigationItems.ts';
import { NavigationMenu, type MenuPosition } from './NavigationMenu.tsx';
import { usePinDrag } from './usePinDrag.ts';

type Props = {
  active: WorkTab;
  disabled: boolean;
  actions: NoteActions;
  preview?: RailId[];
  customize: () => void;
  notify: (message: string) => void;
};

export function NoteNavigation({ active, disabled, actions, preview, customize, notify }: Props) {
  const [appearance, save] = useLocal('appearance', initialLayout);
  const layout = cleanLayout(appearance);
  const pins = preview ?? layout.pinnedRail;
  const selected = activeTool(active);
  const [menu, open] = useState<MenuPosition>();
  const more = useRef<HTMLButtonElement>(null);

  function commit(next: RailId[]) {
    if (!save(withPins(layout, next))) {
      notify(tr('settings.couldNotSaveLocalPreferencesCheckThe'));
      return;
    }
    if (menu?.id && !next.includes(menu.id)) more.current?.focus();
  }

  const drag = usePinDrag(pins, commit);

  function toggle(target: HTMLButtonElement, kind: 'create' | 'more') {
    if (menu?.kind === kind) return open(undefined);
    target.focus({preventScroll: true});
    const rect = target.closest('.note-shortcut')?.getBoundingClientRect() ?? target.getBoundingClientRect();
    const below = kind === 'create' && !target.closest('.rail-collapsed');
    open({ kind, target, x: below ? rect.left : rect.right + 10, y: below ? rect.bottom + 5 : rect.top });
  }

  function context(event: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>, id?: RailId) {
    event.preventDefault();
    const target = event.currentTarget;
    target.focus({preventScroll: true});
    const rect = target.getBoundingClientRect();
    const point = 'clientX' in event && (event.clientX || event.clientY);
    open({kind: 'context', target, id, x: point ? event.clientX : rect.right + 6, y: point ? event.clientY : rect.top});
  }

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, id?: RailId) {
    if (event.key === 'Escape') drag.cancel();
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) context(event, id);
    if ((event.key === 'ArrowDown' || event.key === 'ArrowRight') && (!id || id === 'newNote')) {
      event.preventDefault();
      toggle(event.currentTarget, id ? 'create' : 'more');
    }
  }

  return (
    <>
      {pins.map(id => {
        const Icon = icons[id];
        const create = id === 'newNote';
        const { marker } = drag;
        return (
          <div className="note-shortcut" key={id} data-shortcut={id}
            data-moving={marker?.source === id || undefined}
            data-drop={marker?.target === id ? (marker.after ? 'after' : 'before') : undefined}>
            <button type="button" className="icon-button rail-button" data-create={create || undefined}
              aria-label={label(id)} title={actionTitle(id)} aria-pressed={create ? undefined : selected === id}
              disabled={disabled} {...drag.handlers(id)}
              onKeyDown={e => keyboard(e, id)} onContextMenu={e => context(e, id)}
              onClick={e => {
                open(undefined);
                if (!e.detail || !drag.suppressClick.current) actions[id]();
              }}>
              <Icon size={17} aria-hidden />
              <span className="rail-label">{label(id)}</span>
            </button>
            {create && (
              <button type="button" className="icon-button rail-create-menu" disabled={disabled}
                aria-label={tr('navigation.createMenu')} title={tr('navigation.createMenu')}
                aria-haspopup="menu" aria-expanded={menu?.kind === 'create'}
                onClick={e => toggle(e.currentTarget, 'create')}
                onKeyDown={e => keyboard(e, id)} onContextMenu={e => context(e, id)}>
                <ChevronDown size={14} aria-hidden />
              </button>
            )}
          </div>
        );
      })}
      <button ref={more} type="button" className="icon-button rail-button" data-more-tools
        aria-haspopup="menu" aria-expanded={menu?.kind === 'more'}
        aria-label={tr('navigation.moreTools')} title={tr('navigation.moreTools')}
        aria-pressed={!!selected && !pins.includes(selected)}
        onContextMenu={e => context(e)} onKeyDown={e => keyboard(e)} onClick={e => toggle(e.currentTarget, 'more')}>
        <Ellipsis size={17} aria-hidden />
        <span className="rail-label">{tr('navigation.moreTools')}</span>
        <ChevronRight size={14} className="rail-more-arrow" aria-hidden />
      </button>
      {menu && <NavigationMenu menu={menu} close={() => open(undefined)} pins={pins} selected={selected}
        disabled={disabled} actions={actions} commit={commit} customize={customize} />}
    </>
  );
}
