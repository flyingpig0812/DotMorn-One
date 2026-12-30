import { tr, uiLabel } from '../../../../i18n/index.ts';
import { SidebarSection } from './SidebarSection.tsx';
import { controls, toolNames } from '../../../../shared/preferences.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';

type Props = { settingsDraftModel: SettingsDraftModel };
export function ToolbarSection({ settingsDraftModel }: Props) {
  const { look, choose } = settingsDraftModel;
  return (
    <>
      <SidebarSection layout={look} choose={choose} />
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
      <button className="button" onClick={() => choose({ ...look, tools: controls, omit: [] })}>
        {tr('navigation.resetEditorTools')}
      </button>
    </>
  );
}
