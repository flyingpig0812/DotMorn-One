import { tr, uiLabel } from '../../../../i18n/index.ts';
import { commands, scopeNames } from '../../../../shared/preferences.ts';
import { combo } from '../keyboard-shortcuts.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';
import type { SettingsSaveModel } from '../useSettingsSave.ts';

type Props = { settingsDraftModel: SettingsDraftModel; settingsSaveModel: SettingsSaveModel };
export function ShortcutsSection({ settingsDraftModel, settingsSaveModel }: Props) {
  const { needle, search, keys } = settingsDraftModel;
  const { assign } = settingsSaveModel;
  return (
    <>
      {
        <>
          <p>{tr('settings.selectAShortcutFieldAndPressA')}</p>
          <input
            type="search"
            placeholder={tr('settings.searchCommandsScopesOrKeys')}
            value={needle}
            onChange={(e) => search(e.target.value)}
          />
          {commands
            .filter(([id, n, a]) => (uiLabel(n) + uiLabel(scopeNames[a]) + keys[id]).toLowerCase().includes(needle.toLowerCase()))
            .map(([id, name, area, def]) => (
              <div className="binding" key={id}>
                <span>
                  {uiLabel(name)}
                  <small>
                    {uiLabel(scopeNames[area])} {tr('settings.default')} {def}
                  </small>
                </span>
                <input
                  readOnly
                  value={keys[id]}
                  aria-label={uiLabel(name) + ' ' + uiLabel('快捷键')}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab' || e.key === 'Escape' || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const next = combo(e);
                    if (next) assign(id, next, area);
                  }}
                />
                <button className="button" onClick={() => assign(id, '', area)}>
                  {tr('tasks.clear')}
                </button>
                <button className="button" onClick={() => assign(id, def, area)}>
                  {tr('settings.reset2')}
                </button>
              </div>
            ))}
        </>
      }
    </>
  );
}
