import type { WritingToolsModel } from './useWritingTools.ts';

type Props = { writingToolsModel: WritingToolsModel };
export function FindPanel({ writingToolsModel }: Props) {
  const {
    mode,
    close,
    goto,
    pos,
    enter,
    open,
    box,
    opts,
    set,
    area,
    scoped,
    scope,
    hits,
    disabled,
    show,
    busy,
    stop,
    say,
    replace,
    ask,
    confirm,
    tip,
  } = writingToolsModel;
  return (
    <>
      {mode && (
        <div
          className="write-find"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            e.stopPropagation();
            if (e.key === 'Escape') close();
            if (e.key === 'Enter' || e.key === 'F3') {
              e.preventDefault();
              if (e.shiftKey) goto(pos - 1);
              else enter();
            }
            if (e.ctrlKey && e.key.toLowerCase() === 'h') {
              e.preventDefault();
              open('replace');
            }
          }}
        >
          <input
            ref={box}
            aria-label={mode === 'line' ? '跳转行号' : '文内查找'}
            placeholder={mode === 'line' ? '输入行号' : '查找 · \\n 匹配换行'}
            value={opts.query}
            onChange={(e) => set({ ...opts, query: e.target.value })}
          />
          {mode === 'line' ? (
            <button onClick={enter}>跳转</button>
          ) : (
            <>
              {(
                [
                  ['exact', '区分大小写'],
                  ['whole', '全字'],
                  ['regex', '正则'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} aria-pressed={opts[k]} onClick={() => set({ ...opts, [k]: !opts[k] })}>
                  {l}
                </button>
              ))}
              <button
                disabled={area.current.from === area.current.to}
                aria-pressed={scoped}
                onClick={() => scope(!scoped)}
              >
                仅选区
              </button>
              <span>
                {pos + 1} / {hits.length}
              </span>
              <button disabled={!hits.length} aria-label="上一个匹配" onClick={() => goto(pos - 1)}>
                ↑
              </button>
              <button disabled={!hits.length} aria-label="下一个匹配" onClick={() => goto(pos + 1)}>
                ↓
              </button>
              <button
                disabled={disabled}
                aria-pressed={mode === 'replace'}
                onClick={() => show(mode === 'replace' ? 'find' : 'replace')}
              >
                替换
              </button>
              {busy && (
                <button
                  onClick={() => {
                    stop();
                    say('已停止');
                  }}
                >
                  停止
                </button>
              )}
              {mode === 'replace' && (
                <>
                  <input
                    aria-label="替换为"
                    placeholder="替换为"
                    value={opts.replacement}
                    onChange={(e) => set({ ...opts, replacement: e.target.value })}
                  />
                  <button disabled={disabled || !hits.length} onClick={() => replace(false)}>
                    替换当前
                  </button>
                  <button disabled={disabled || !hits.length} onClick={() => replace(true)}>
                    {ask ? '确认替换 ' + hits.length + ' 处' : '全部替换'}
                  </button>
                  {ask && <button onClick={() => confirm(false)}>取消</button>}
                </>
              )}
            </>
          )}
          {tip && <span role="status">{tip}</span>}
          <button aria-label="关闭文内查找" onClick={close}>
            ×
          </button>
        </div>
      )}
    </>
  );
}
