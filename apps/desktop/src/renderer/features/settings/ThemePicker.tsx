import { tr, uiLabel } from '../../../i18n/index.ts';
import { Check, Flower2, Monitor, Moon, Palette, Sun } from 'lucide-react';
import { useId, useState } from 'react';
import { themeColors, type ThemeChoice } from '../../../shared/theme.ts';

const choices = ['system', 'light', 'dark', 'lavender'] as const;
const icons = { system: Monitor, light: Sun, dark: Moon, lavender: Flower2 };
const nameOf = (id: ThemeChoice) => (id === 'system' ? '跟随系统' : themeColors[id].name);

type Props = { value: ThemeChoice; select: (id: ThemeChoice) => void };

export function ThemeMenu({ value, select }: Props) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <button
        type="button"
        className="icon-button rail-button theme-trigger"
        title={tr('settings.switchTheme')}
        aria-label={tr('settings.switchTheme')}
        aria-haspopup="menu"
        aria-expanded={expanded}
        popoverTarget={id}
      >
        <Palette size={17} aria-hidden="true" />
        <span className="rail-label">{tr('settings.switchTheme')}</span>
      </button>
      <div
        id={id}
        role="menu"
        aria-label={tr('settings.theme')}
        popover="auto"
        className="theme-menu"
        onToggle={(event) => setExpanded(event.newState === 'open')}
        onKeyDown={(event) => {
          const menu = event.currentTarget;
          const items = Array.from(menu.querySelectorAll('button'));
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          const keys: Record<string, number> = {
            ArrowUp: (index + items.length - 1) % items.length,
            ArrowDown: (index + 1) % items.length,
            Home: 0,
            End: items.length - 1,
          };
          if (event.key === 'Tab') menu.hidePopover();
          if (!Object.hasOwn(keys, event.key)) return;
          event.preventDefault();
          items[keys[event.key]].focus();
        }}
      >
        <strong>{tr('settings.theme')}</strong>
        {choices.map((choice) => {
          const Icon = icons[choice];
          return (
            <button
              key={choice}
              role="menuitemradio"
              aria-checked={choice === value}
              ref={(item) => {
                if (item) item.autofocus = choice === value;
              }}
              type="button"
              tabIndex={-1}
              onClick={(event) => {
                event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
                select(choice);
              }}
            >
              <Icon size={16} aria-hidden="true" />
              {uiLabel(nameOf(choice))}
              {choice === value && <Check size={15} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function ThemeCards({ value, select }: Props) {
  return (
    <div className="theme-cards" role="group" aria-label={tr('settings.theme')}>
      {choices.map((choice) => (
        <button
          type="button"
          key={choice}
          className="theme-card"
          data-palette={choice}
          aria-pressed={choice === value}
          onClick={() => select(choice)}
        >
          <span className="theme-swatch" aria-hidden="true">
            <i />
            <i />
          </span>
          <span>{uiLabel(nameOf(choice))}</span>
          {value === choice && <Check size={15} aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}
