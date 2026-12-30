import { tr, uiLabel } from '../../../../i18n/index.ts';
import { downloadJson } from '../../../lib/download.ts';
import { railNames, type RailId } from '../../../../shared/note-rail.ts';
import { commands, preferenceFile, toolNames } from '../../../../shared/preferences.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';

function display(value: unknown) {
  if (Array.isArray(value)) return value.map(id => uiLabel(toolNames[id] || railNames[id as RailId] || id)).join(', ');
  if (typeof value === 'boolean') return value ? tr('settings.enabled') : tr('settings.disabled');
  if (value === 'light' || value === 'dark' || value === 'lavender')
    return uiLabel({ light: '浅色', dark: '深色', lavender: '浅紫' }[value]);
  return uiLabel(String(value));
}

type Props = { settingsDraftModel: SettingsDraftModel };
export function MigrationSection({ settingsDraftModel }: Props) {
  const { portable, error, preview, pending, palette, look, keys, color, choose, bind, show } = settingsDraftModel;
  return (
    <>
      {
        <>
          <h3>{tr('settings.importOrExportLocalPreferences')}</h3>
          <p>{tr('settings.sharesOnlyThemeWidthDensityToolbarSidebar')}</p>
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
            {tr('settings.exportPreferences')}
          </button>
          <label>
            {tr('settings.importPreferences')}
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
              <h3>{tr('settings.pendingChanges')}</h3>
              {(
                [
                  ['主题', palette, pending.theme],
                  ['跟随系统', look.system, pending.layout.system],
                  ['宽度', look.width, pending.layout.width],
                  ['紧凑', look.dense, pending.layout.dense],
                  ['工具顺序', look.tools, pending.layout.tools],
                  ['隐藏工具', look.omit, pending.layout.omit],
                  [tr('navigation.pinnedTools'), look.pinnedRail, pending.layout.pinnedRail],
                  ...commands.map(([id, n]) => [n, keys[id], pending.keys[id]]),
                ] as const
              )
                .filter(([, a, b]) => String(a) !== String(b))
                .map(([n, a, b]) => (
                  <p key={String(n)}>
                    {uiLabel(String(n))}　{display(a) || tr('settings.empty')} → {display(b) || tr('settings.empty')}
                  </p>
                ))}
              <button
                className="button"
                onClick={() => {
                  color(pending.theme);
                  choose(pending.layout);
                  bind(pending.keys);
                  preview(undefined);
                  show('appearance');
                }}
              >
                {tr('settings.previewChangesThenSaveToApply')}
              </button>
            </>
          )}
        </>
      }
    </>
  );
}
