import { tr } from '../../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../../platform/index.ts';
import { type SettingsProps } from '../settingsModel.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';
import type { SettingsSaveModel } from '../useSettingsSave.ts';

type Props = {
  settingsDraftModel: SettingsDraftModel;
  props: SettingsProps;
  settingsSaveModel: SettingsSaveModel;
};
export function WorkspaceSection({ settingsDraftModel, props, settingsSaveModel }: Props) {
  const { restore, setRestore, showLayouts, toggleLayouts, error } = settingsDraftModel;
  const { root, layouts } = props;
  const { cancel } = settingsSaveModel;
  return (
    <>
      {
        <>
          <h3>{tr('settings.restoreAtStartup')}</h3>
          <label>
            {tr('settings.reopenPreviousTabsOnStartup')}
            <input
              type="checkbox"
              checked={restore.tabs}
              onChange={(e) => setRestore({ ...restore, tabs: e.target.checked })}
            />
          </label>
          <label>
            {tr('settings.rememberSidebarWidthsAndSplitPanes')}
            <input
              type="checkbox"
              checked={restore.layout}
              onChange={(e) => setRestore({ ...restore, layout: e.target.checked })}
            />
          </label>
          <p className="pref-help">{tr('settings.dragSidebarEdgesToResizeDoubleClick')}</p>
          <div className="pref-actions">
            <button
              type="button"
              className="button"
              disabled={!root}
              aria-expanded={showLayouts}
              onClick={() => toggleLayouts(!showLayouts)}
            >
              {tr('settings.manageSavedLayouts')}
            </button>
            <button
              type="button"
              className="button"
              onClick={async () => {
                try {
                  await hostPlatform.workspace.resetWindows();
                  error('');
                } catch {
                  error('窗口位置重置失败，请重试。');
                }
              }}
            >
              {tr('settings.resetWindowPosition')}
            </button>
          </div>
          {showLayouts && root && layouts(cancel)}
        </>
      }
    </>
  );
}
