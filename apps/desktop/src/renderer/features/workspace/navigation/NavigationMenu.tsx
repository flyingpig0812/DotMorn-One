import { ArrowDown, ArrowUp, Pin, PinOff, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { tr } from '../../../../i18n/index.ts';
import { defaultPins, movePin, railIds, togglePin, type RailId } from '../../../../shared/note-rail.ts';
import { Popup } from '../../../ui/Popup.tsx';
import { bindings } from '../../settings/keyboard-shortcuts.ts';
import { actionTitle, createIds, groups, icons, label, type NoteActions } from './navigationItems.ts';

export type MenuPosition = {
  kind: 'create' | 'more' | 'context';
  target: HTMLButtonElement;
  x: number;
  y: number;
  id?: RailId;
};

type Props = {
  menu: MenuPosition;
  close: () => void;
  pins: RailId[];
  selected?: RailId;
  disabled: boolean;
  actions: NoteActions;
  customize: () => void;
  commit: (next: RailId[]) => void;
};

function CreateItems({actions, disabled}: Pick<Props, 'actions' | 'disabled'>) {
  const shortcut = bindings().n;
  return createIds.map(id => {
    const Icon = icons[id];
    return (
      <button type="button" key={id} role="menuitem" data-open={id} disabled={disabled} onClick={actions[id]}>
        <Icon aria-hidden /> {actionTitle(id)}
        {id === 'newNote' && shortcut && <kbd>{shortcut}</kbd>}
      </button>
    );
  });
}

function MoreTools({pins, selected, actions, disabled, commit}: Props) {
  return groups.map(([heading, ids]) => {
    const tools = ids.filter(id => !pins.includes(id));
    if (!tools.length) return null;
    return (
      <section key={heading} role="group" aria-label={tr(heading)} className="rail-menu-group">
        <div className="rail-menu-heading" aria-hidden>{tr(heading)}</div>
        {tools.map(id => {
          const Icon = icons[id];
          const pin = tr('navigation.pinnedLabel', { name: label(id) });
          return (
            <div className="rail-menu-row" key={id}
              onKeyDown={e => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                const selector = e.key === 'ArrowRight' ? '[data-pin]' : '[data-open]';
                const next = e.currentTarget.querySelector<HTMLButtonElement>(selector);
                if (!next || next.disabled) return;
                e.preventDefault();
                next.focus();
              }}>
              <button type="button" role="menuitem" data-open={id} onClick={actions[id]} disabled={disabled}
                aria-current={selected === id ? 'page' : undefined} title={actionTitle(id)}>
                <Icon aria-hidden /> {label(id)}
              </button>
              <button type="button" role="menuitem" className="rail-pin" title={pin} aria-label={pin}
                data-pin={id} onClick={() => commit(togglePin(pins, id))}>
                <Pin aria-hidden />
              </button>
            </div>
          );
        })}
      </section>
    );
  });
}

function PinActions({id, pins, commit}: { id: RailId } & Pick<Props, 'pins' | 'commit'>) {
  const index = pins.indexOf(id);
  return (
    <>
      <button type="button" role="menuitem" data-unpin={id} aria-label={tr('navigation.unpinLabel', {name: label(id)})} onClick={() => commit(togglePin(pins, id))}>
        <PinOff aria-hidden /> {tr('navigation.removeFromRail')}
      </button>
      <button type="button" role="menuitem" data-move="up" disabled={index <= 0} onClick={() => commit(movePin(pins, id, index - 1))}>
        <ArrowUp aria-hidden /> {tr('database.moveUp')}
      </button>
      <button type="button" role="menuitem" data-move="down" disabled={index >= pins.length - 1} onClick={() => commit(movePin(pins, id, index + 1))}>
        <ArrowDown aria-hidden /> {tr('database.moveDown')}
      </button>
      <hr />
    </>
  );
}

export function NavigationMenu(props: Props) {
  const {menu, close, customize, commit, pins} = props;
  const {kind, x, y, id, target} = menu;
  const title = id ? label(id) : tr(kind === 'create' ? 'navigation.createMenu' : 'navigation.moreTools');
  return (
    <Popup kind="rail" title={title} x={x} y={y} dismiss={close} trigger={target}>
      {kind === 'create' && <CreateItems {...props} />}
      {kind === 'more' && <MoreTools {...props} />}
      {kind === 'context' && id === 'newNote' && <><CreateItems {...props} /><hr /></>}
      {kind === 'context' && id && <PinActions id={id} pins={pins} commit={commit} />}
      {kind !== 'create' && (
        <>
          {kind === 'more' && pins.length < railIds.length && <hr />}
          <button type="button" role="menuitem" data-customize-rail onClick={customize}>
            <SlidersHorizontal aria-hidden /> {tr('navigation.customizeRail')}
          </button>
          {kind === 'context' && (
            <button type="button" role="menuitem" data-reset-rail onClick={() => commit([...defaultPins])}>
              <RotateCcw aria-hidden /> {tr('navigation.resetRail')}
            </button>
          )}
        </>
      )}
    </Popup>
  );
}
