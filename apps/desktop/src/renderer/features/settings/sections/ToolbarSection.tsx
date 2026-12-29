import { tr, uiLabel } from '../../../../i18n/index.ts';
import { controls, optionalRail, toolNames, railNames } from '../../../../shared/preferences.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';

type Props = { settingsDraftModel: SettingsDraftModel };
export function ToolbarSection({ settingsDraftModel }: Props) {
  const { look, choose } = settingsDraftModel;
  return (
    <>
      {
        <>
          <h3>{tr('settings.editorToolbar')}</h3>
          <p>{tr('settings.uncheckedToolsRemainAvailableUnderMoreEditing')}</p>
          {look.tools.map((n, i) => (
            <div className="pref-tool" key={n}>
              <label>
                <input
                  type="checkbox"
                  checked={!look.omit.includes(n)}
                  onChange={(e) =>
                    choose({
                      ...look,
                      omit: e.target.checked ? look.omit.filter((a) => a !== n) : [...look.omit, n],
                    })
                  }
                />
                {uiLabel(toolNames[n])}
              </label>
              {[-1, 1].map((d) => (
                <button
                  className="button"
                  key={d}
                  aria-label={uiLabel(d < 0 ? '上移' : '下移') + ' ' + uiLabel(toolNames[n])}
                  disabled={!look.tools[i + d]}
                  onClick={() => {
                    const tools = look.tools.slice();
                    tools.splice(i, 1);
                    tools.splice(i + d, 0, n);
                    choose({ ...look, tools });
                  }}
                >
                  {d < 0 ? '↑' : '↓'}
                </button>
              ))}
            </div>
          ))}
          <h3>{tr('settings.sidebar')}</h3>
          <p>{tr('settings.notesTasksSettingsAndThemeAlwaysRemain')}</p>
          {optionalRail.map((n) => (
            <label key={n}>
              {uiLabel(railNames[n])}
              <input
                type="checkbox"
                checked={!look.rail.includes(n)}
                onChange={(e) =>
                  choose({
                    ...look,
                    rail: e.target.checked ? look.rail.filter((a) => a !== n) : [...look.rail, n],
                  })
                }
              />
            </label>
          ))}
          <button className="button" onClick={() => choose({ ...look, tools: controls, omit: [], rail: [] })}>
            {tr('settings.restoreToolbarSidebar')}
          </button>
        </>
      }
    </>
  );
}
