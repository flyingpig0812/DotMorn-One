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
          <h3>阅读与排版</h3>
          <label>
            阅读与编辑宽度
            <select
              aria-label="阅读与编辑宽度"
              aria-describedby="width-hint"
              value={look.width}
              onChange={(e) => choose({ ...look, width: e.target.value as LayoutPrefs['width'] })}
            >
              {['固定', '舒适', '全宽'].map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </label>
          <p id="width-hint" className="width-hint">
            {
              {
                全宽: '随窗格展开，两侧各留 12 像素，适合代码和表格。',
                舒适: '正文居中，左右留白随窗口宽度调整。',
                固定: '正文居中，宽度最多 720 像素。',
              }[look.width]
            }
          </p>
          <PresetField
            label="正文字体"
            value={v.font}
            choices={['Microsoft YaHei UI', 'Microsoft YaHei', 'DengXian', 'SimSun', 'Segoe UI', 'Arial']}
            change={(font) => change({ ...v, font })}
          />
          <PresetField
            label="代码字体"
            value={v.mono}
            choices={['Cascadia Mono', 'Cascadia Code', 'Consolas', 'Courier New', 'JetBrains Mono', 'Fira Code']}
            change={(mono) => change({ ...v, mono })}
          />
          <PresetField
            label="字号（11–32）"
            value={v.size}
            choices={Array.from({ length: 22 }, (_, i) => String(i + 11))}
            numeric={{ min: 11, max: 32, step: 1 }}
            change={(size) => change({ ...v, size: +size })}
          />
          <PresetField
            label="行高（1–3）"
            value={v.height}
            choices={Array.from({ length: 21 }, (_, i) => String((i + 10) / 10))}
            numeric={{ min: 1, max: 3, step: 0.1 }}
            change={(height) => change({ ...v, height: +height })}
          />
          <p className="pref-help">可直接输入本机字体名称。未安装的字体会自动回退。</p>
          <h3>编辑行为</h3>
          <label>
            显示行号
            <input
              type="checkbox"
              checked={v.numbers}
              onChange={(e) => change({ ...v, numbers: e.target.checked })}
            />
          </label>
          <label>
            自动换行
            <input type="checkbox" checked={v.wrap} onChange={(e) => change({ ...v, wrap: e.target.checked })} />
          </label>
          <div className="markdown-body pref-sample">
            用笔记记录想法。 <code>const value = 42</code>
          </div>
        </>
      }
    </>
  );
}
