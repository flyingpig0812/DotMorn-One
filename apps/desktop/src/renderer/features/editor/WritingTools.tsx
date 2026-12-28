import { format } from './editor-format.ts';
import { selectedFence } from './code-tools.ts';
import { Popup } from '../../ui/Popup.tsx';
import { commands, type WritingToolsProps } from './writingCommands.ts';
import { useWritingTools } from './useWritingTools.ts';
import { FindPanel } from './FindPanel.tsx';

export function WritingTools(props: WritingToolsProps) {
  const writingToolsModel = useWritingTools(props);
  const { loc, owner, menu, disabled, clipboard, open, focus, hint, choice, apply } = writingToolsModel;
  const { v } = props;
  return (
    <>
      <FindPanel writingToolsModel={writingToolsModel} />
      {loc && (
        <Popup {...loc} title="编辑操作" owner={owner} dismiss={() => menu(undefined)}>
          <button disabled={disabled} onClick={() => clipboard('cut')}>
            剪切
          </button>
          <button onClick={() => clipboard('copy')}>复制</button>
          <button disabled={disabled} onClick={() => clipboard('paste')}>
            粘贴
          </button>
          <button disabled={disabled} onClick={() => clipboard('plain')}>
            粘贴为纯文本
          </button>
          <button disabled={disabled} onClick={() => format(v, 'link')}>
            插入链接
          </button>
          <button
            disabled={disabled || !selectedFence(v.state)}
            onClick={() => v.dom.dispatchEvent(new CustomEvent('code-action', { detail: 'format' }))}
          >
            格式化代码
          </button>
          <button onClick={() => open('find')}>文内查找</button>
          <button onClick={focus}>切换专注写作</button>
          <hr />
          {Object.entries(commands).map(([name, fn]) => (
            <button
              disabled={disabled}
              key={name}
              onClick={() => {
                fn(v);
                v.focus();
              }}
            >
              {name}
            </button>
          ))}
        </Popup>
      )}
      {hint && (
        <div className="file-context-menu slash-menu" style={{ left: hint.x, top: hint.y }}>
          {hint.items.map(([name, action], i) => (
            <button
              key={name}
              aria-pressed={choice === i}
              onMouseDown={(e) => {
                e.preventDefault();
                apply(action);
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export { writingPlugin, codeIndent } from './writingCommands.ts';
