import { controls, optionalRail } from '../../../../shared/preferences.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';

type Props = { settingsDraftModel: SettingsDraftModel };
export function ToolbarSection({ settingsDraftModel }: Props) {
  const { look, choose } = settingsDraftModel;
  return (
    <>
      {
        <>
          <h3>编辑工具条</h3>
          <p>取消勾选后可从“更多编辑操作”使用。</p>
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
                {n}
              </label>
              {[-1, 1].map((d) => (
                <button
                  className="button"
                  key={d}
                  aria-label={(d < 0 ? '上移' : '下移') + n}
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
          <h3>侧栏</h3>
          <p>笔记、任务、设置和主题入口始终保留。</p>
          {optionalRail.map((n) => (
            <label key={n}>
              {n}
              <input
                type="checkbox"
                checked={!look.rail.includes(n)}
                onChange={(e) =>
                  choose({
                    ...look,
                    rail: e.target.checked ? look.rail.filter((a) => a !== n) : [...look.rail, n],
                  })
                }
              />
            </label>
          ))}
          <button className="button" onClick={() => choose({ ...look, tools: controls, omit: [], rail: [] })}>
            恢复工具条与侧栏
          </button>
        </>
      }
    </>
  );
}
