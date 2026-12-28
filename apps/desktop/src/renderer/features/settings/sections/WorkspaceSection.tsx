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
          <h3>启动时恢复</h3>
          <label>
            启动时恢复上次打开的标签
            <input
              type="checkbox"
              checked={restore.tabs}
              onChange={(e) => setRestore({ ...restore, tabs: e.target.checked })}
            />
          </label>
          <label>
            记住侧栏宽度和分屏状态
            <input
              type="checkbox"
              checked={restore.layout}
              onChange={(e) => setRestore({ ...restore, layout: e.target.checked })}
            />
          </label>
          <p className="pref-help">拖动侧栏边缘调整宽度，双击恢复默认宽度。分屏中的笔记随标签一起恢复。</p>
          <div className="pref-actions">
            <button
              type="button"
              className="button"
              disabled={!root}
              aria-expanded={showLayouts}
              onClick={() => toggleLayouts(!showLayouts)}
            >
              管理已保存的布局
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
              重置窗口位置
            </button>
          </div>
          {showLayouts && root && layouts(cancel)}
        </>
      }
    </>
  );
}
