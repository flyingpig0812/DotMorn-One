import { commands } from '../../../../shared/preferences.ts';
import { combo } from '../keyboard-shortcuts.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';
import type { SettingsSaveModel } from '../useSettingsSave.ts';

type Props = { settingsDraftModel: SettingsDraftModel; settingsSaveModel: SettingsSaveModel };
export function ShortcutsSection({ settingsDraftModel, settingsSaveModel }: Props) {
  const { needle, search, keys } = settingsDraftModel;
  const { assign } = settingsSaveModel;
  return (
    <>
      {
        <>
          <p>选中按键框后按组合键。系统级快录在任务清单单独设置。</p>
          <input
            type="search"
            placeholder="搜索命令、作用域或按键"
            value={needle}
            onChange={(e) => search(e.target.value)}
          />
          {commands
            .filter(([id, n, a]) => (n + a + keys[id]).toLowerCase().includes(needle.toLowerCase()))
            .map(([id, name, area, def]) => (
              <div className="binding" key={id}>
                <span>
                  {name}
                  <small>
                    {area} · 默认 {def}
                  </small>
                </span>
                <input
                  readOnly
                  value={keys[id]}
                  aria-label={name + '快捷键'}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab' || e.key === 'Escape' || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const next = combo(e);
                    if (next) assign(id, next, area);
                  }}
                />
                <button className="button" onClick={() => assign(id, '', area)}>
                  清除
                </button>
                <button className="button" onClick={() => assign(id, def, area)}>
                  重置
                </button>
              </div>
            ))}
        </>
      }
    </>
  );
}
