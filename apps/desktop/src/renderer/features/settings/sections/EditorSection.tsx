import { tr, uiLabel } from '../../../../i18n/index.ts';
import { PresetField } from '../SettingsNavigation.tsx';
import { type LayoutPrefs } from '../../../../shared/preferences.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';

type Props = { settingsDraftModel: SettingsDraftModel };
export function EditorSection({ settingsDraftModel }: Props) {
  const { look, choose, v, change } = settingsDraftModel;
  return (
    <>
      {
        <>
          <h3>{tr('settings.readingTypography')}</h3>
          <label>
            {tr('settings.readingAndEditingWidth')}
            <select
              aria-label={tr('settings.readingAndEditingWidth')}
              aria-describedby="width-hint"
              value={look.width}
              onChange={(e) => choose({ ...look, width: e.target.value as LayoutPrefs['width'] })}
            >
              {['固定', '舒适', '全宽'].map((w) => (
                <option key={w} value={w}>{uiLabel(w)}</option>
              ))}
            </select>
          </label>
          <p id="width-hint" className="width-hint">
            {
              {
                全宽: uiLabel('随窗格展开，两侧各留 12 像素，适合代码和表格。'),
                舒适: uiLabel('正文居中，左右留白随窗口宽度调整。'),
                固定: uiLabel('正文居中，宽度最多 720 像素。'),
              }[look.width]
            }
          </p>
          <PresetField
            label={tr('settings.textFont')}
            value={v.font}
            choices={['Microsoft YaHei UI', 'Microsoft YaHei', 'DengXian', 'SimSun', 'Segoe UI', 'Arial']}
            change={(font) => change({ ...v, font })}
          />
          <PresetField
            label={tr('settings.codeFont')}
            value={v.mono}
            choices={['Cascadia Mono', 'Cascadia Code', 'Consolas', 'Courier New', 'JetBrains Mono', 'Fira Code']}
            change={(mono) => change({ ...v, mono })}
          />
          <PresetField
            label={tr('settings.fontSize1132')}
            value={v.size}
            choices={Array.from({ length: 22 }, (_, i) => String(i + 11))}
            numeric={{ min: 11, max: 32, step: 1 }}
            change={(size) => change({ ...v, size: +size })}
          />
          <PresetField
            label={tr('settings.lineHeight13')}
            value={v.height}
            choices={Array.from({ length: 21 }, (_, i) => String((i + 10) / 10))}
            numeric={{ min: 1, max: 3, step: 0.1 }}
            change={(height) => change({ ...v, height: +height })}
          />
          <p className="pref-help">{tr('settings.enterALocalFontNameUnavailableFonts')}</p>
          <h3>{tr('settings.editorBehavior')}</h3>
          <label>
            {tr('settings.showLineNumbers')}
            <input
              type="checkbox"
              checked={v.numbers}
              onChange={(e) => change({ ...v, numbers: e.target.checked })}
            />
          </label>
          <label>
            {tr('settings.wordWrap')}
            <input type="checkbox" checked={v.wrap} onChange={(e) => change({ ...v, wrap: e.target.checked })} />
          </label>
          <div className="markdown-body pref-sample">
            {tr('settings.captureIdeasInNotes')} <code>const value = 42</code>
          </div>
        </>
      }
    </>
  );
}
