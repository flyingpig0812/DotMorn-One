import { downloadJson } from '../../../lib/download.ts';
import { commands, preferenceFile } from '../../../../shared/preferences.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';

type Props = { settingsDraftModel: SettingsDraftModel };
export function MigrationSection({ settingsDraftModel }: Props) {
  const { portable, error, preview, pending, palette, look, keys, color, choose, bind, show } = settingsDraftModel;
  return (
    <>
      {
        <>
          <h3>导入或导出本机偏好</h3>
          <p>仅共享主题、宽度、密度、工具条、侧栏和快捷键。忽略未知字段，其他设备信息留在本机。</p>
          <button
            className="button"
            onClick={() => {
              try {
                downloadJson(portable(), 'DotMorn-One-preferences.json', 3000);
              } catch (e) {
                error((e as Error).message);
              }
            }}
          >
            导出偏好
          </button>
          <label>
            导入偏好
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                preview(undefined);
                error('');
                if (!f) return;
                try {
                  if (f.size > 65536) throw Error('文件过大');
                  preview(preferenceFile(JSON.parse(await f.text())));
                } catch (x) {
                  error(x instanceof SyntaxError ? '偏好文件格式无效' : (x as Error).message);
                }
              }}
            />
          </label>
          {pending && (
            <>
              <h3>待应用的变更</h3>
              {(
                [
                  ['主题', palette, pending.theme],
                  ['跟随系统', look.system, pending.layout.system],
                  ['宽度', look.width, pending.layout.width],
                  ['紧凑', look.dense, pending.layout.dense],
                  ['工具顺序', look.tools, pending.layout.tools],
                  ['隐藏工具', look.omit, pending.layout.omit],
                  ['隐藏侧栏', look.rail, pending.layout.rail],
                  ...commands.map(([id, n]) => [n, keys[id], pending.keys[id]]),
                ] as const
              )
                .filter(([, a, b]) => String(a) !== String(b))
                .map(([n, a, b]) => (
                  <p key={String(n)}>
                    {String(n)}　{String(a) || '空'} → {String(b) || '空'}
                  </p>
                ))}
              <button
                className="button"
                onClick={() => {
                  color(pending.theme);
                  choose(pending.layout);
                  bind(pending.keys);
                  preview(undefined);
                  show('外观与主题');
                }}
              >
                载入预览，保存设置后生效
              </button>
            </>
          )}
        </>
      }
    </>
  );
}
