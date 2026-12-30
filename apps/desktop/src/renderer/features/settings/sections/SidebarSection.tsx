import { ChevronDown, ChevronUp } from 'lucide-react';
import { tr, uiLabel } from '../../../../i18n/index.ts';
import { defaultPins, movePin, railIds, railNames, togglePin, type RailId } from '../../../../shared/note-rail.ts';
import { withPins, type LayoutPrefs } from '../../../../shared/preferences.ts';

type Props = { layout: LayoutPrefs; choose: (next: LayoutPrefs) => void };

export function SidebarSection({layout, choose}: Props) {
  const pins = layout.pinnedRail;
  const change = (next: RailId[]) => choose(withPins(layout, next));
  const items = [...pins, ...railIds.filter(id => !pins.includes(id))];
  return (
    <section className="pref-rail" aria-label={tr('settings.sidebar')}>
      <div className="pref-rail-header">
        <h3>{tr('settings.sidebar')}</h3>
        <button type="button" className="button" data-reset-rail onClick={() => change([...defaultPins])}>
          {tr('navigation.resetRail')}
        </button>
      </div>
      <p className="pref-help">{tr('navigation.pinHelp')}</p>
      {items.map((id, i) => {
        const name = uiLabel(railNames[id]);
        const pinned = i < pins.length;
        return (
          <div className="pref-rail-row" key={id} data-rail-id={id}>
            <label>
              <input type="checkbox" checked={pinned} onChange={() => change(togglePin(pins, id))} />
              {name}
            </label>
            {pinned && ([-1, 1] as const).map(direction => {
              const title = tr(direction < 0 ? 'navigation.moveLabelUp' : 'navigation.moveLabelDown', {name});
              const Icon = direction < 0 ? ChevronUp : ChevronDown;
              const to = i + direction;
              return (
                <button type="button" key={direction} className="icon-button" title={title} aria-label={title}
                  disabled={!pins[to]} onClick={() => change(movePin(pins, id, to))}>
                  <Icon size={16} aria-hidden />
                </button>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
