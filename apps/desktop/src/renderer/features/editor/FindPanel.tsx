import { tr } from '../../../i18n/index.ts';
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
            aria-label={mode === 'line' ? tr('editor.goToLine') : tr('editor.findInNote')}
            placeholder={mode === 'line' ? tr('editor.lineNumber') : tr('editor.findUseNForALineBreak')}
            value={opts.query}
            onChange={(e) => set({ ...opts, query: e.target.value })}
          />
          {mode === 'line' ? (
            <button onClick={enter}>{tr('editor.go')}</button>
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
                {tr('editor.selectionOnly')}
              </button>
              <span>
                {pos + 1} / {hits.length}
              </span>
              <button disabled={!hits.length} aria-label={tr('editor.previousMatch')} onClick={() => goto(pos - 1)}>
                ↑
              </button>
              <button disabled={!hits.length} aria-label={tr('editor.nextMatch')} onClick={() => goto(pos + 1)}>
                ↓
              </button>
              <button
                disabled={disabled}
                aria-pressed={mode === 'replace'}
                onClick={() => show(mode === 'replace' ? 'find' : 'replace')}
              >
                {tr('editor.replace')}
              </button>
              {busy && (
                <button
                  onClick={() => {
                    stop();
                    say('已停止');
                  }}
                >
                  {tr('editor.stop')}
                </button>
              )}
              {mode === 'replace' && (
                <>
                  <input
                    aria-label={tr('editor.replaceWith')}
                    placeholder={tr('editor.replaceWith')}
                    value={opts.replacement}
                    onChange={(e) => set({ ...opts, replacement: e.target.value })}
                  />
                  <button disabled={disabled || !hits.length} onClick={() => replace(false)}>
                    {tr('editor.replaceCurrent')}
                  </button>
                  <button disabled={disabled || !hits.length} onClick={() => replace(true)}>
                    {ask ? tr('editor.confirmReplacement') + ' ' + hits.length + ' ' + tr('editor.matches') : tr('editor.replaceAll')}
                  </button>
                  {ask && <button onClick={() => confirm(false)}>{tr('common.cancel')}</button>}
                </>
              )}
            </>
          )}
          {tip && <span role="status">{tip}</span>}
          <button aria-label={tr('editor.closeFindBar')} onClick={close}>
            ×
          </button>
        </div>
      )}
    </>
  );
}
