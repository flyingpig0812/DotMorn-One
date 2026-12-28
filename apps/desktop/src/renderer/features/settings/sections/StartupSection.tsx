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
                <legend>点击主窗口右上角 × 时</legend>
                {[false, true].map((hide) => {
                  const text = hide ? '隐藏到系统托盘' : '直接退出程序';
                  return (
                    <label key={text}>
                      <input
                        type="radio"
                        name="close-action"
                        aria-label={text}
                        checked={tray.close === hide}
                        disabled={hide && !tray.enabled}
                        onChange={() => {
                          markTray(true);
                          updateTray({ ...tray, close: hide });
                        }}
                      />
                      <span>
                        {text}
                        <small>
                          {hide
                            ? tray.enabled
                              ? '保留当前窗口，后台提醒和同步按设置运行。'
                              : '请先开启「显示系统托盘图标」。'
                            : '检查未保存的内容后退出，停止后台提醒和同步。'}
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
              {title && <h3>{title}</h3>}
              <label style={{ opacity: disabled ? 0.55 : 1 }}>
                <span>
                  {label}
                  <small style={{ display: 'block', color: 'var(--muted)' }}>{help}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={label}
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
        <p>正在读取本机设置…</p>
      )}
    </>
  );
}
