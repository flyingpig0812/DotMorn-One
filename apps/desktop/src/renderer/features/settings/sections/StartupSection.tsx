import { tr, uiLabel } from '../../../../i18n/index.ts';
import { trayOptions } from '../../../../shared/tray.ts';
import { trayFields } from '../settingsModel.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';

type Props = { settingsDraftModel: SettingsDraftModel };
export function StartupSection({ settingsDraftModel }: Props) {
  const { tray, markTray, updateTray } = settingsDraftModel;
  return (
    <>
      {tray ? (
        trayFields.map(([key, label, help, title]) => {
          if (key === 'lowMemory' && typeof tray.lowMemory !== 'boolean') return null;
          if (key === 'close')
            return (
              <fieldset className="close-choice" key={key}>
                <legend>{tr('settings.whenClosingTheMainWindow')}</legend>
                {[false, true].map((hide) => {
                  const text = hide ? '隐藏到系统托盘' : '直接退出程序';
                  return (
                    <label key={text}>
                      <input
                        type="radio"
                        name="close-action"
                        aria-label={uiLabel(text)}
                        checked={tray.close === hide}
                        disabled={hide && !tray.enabled}
                        onChange={() => {
                          markTray(true);
                          updateTray({ ...tray, close: hide });
                        }}
                      />
                      <span>
                        {uiLabel(text)}
                        <small>
                          {hide
                            ? tray.enabled
                              ? tr('settings.keepTheWindowInTheBackgroundReminders')
                              : tr('settings.enableTheSystemTrayIconFirst')
                            : tr('settings.checkForUnsavedEditsAndQuitBackground')}
                        </small>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            );
          const disabled =
            (key === 'quiet' && !tray.startup) ||
            (!tray.enabled && !['enabled', 'startup', 'confirm', 'lowMemory'].includes(key));
          return (
            <div key={key}>
              {title && <h3>{uiLabel(title)}</h3>}
              <label style={{ opacity: disabled ? 0.55 : 1 }}>
                <span>
                  {uiLabel(label)}
                  <small style={{ display: 'block', color: 'var(--muted)' }}>{uiLabel(help)}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiLabel(label)}
                  disabled={disabled}
                  checked={tray[key]}
                  onChange={(e) => {
                    markTray(true);
                    updateTray(trayOptions({ ...tray, [key]: e.target.checked }));
                  }}
                />
              </label>
            </div>
          );
        })
      ) : (
        <p>{tr('settings.readingLocalSettings')}</p>
      )}
    </>
  );
}
