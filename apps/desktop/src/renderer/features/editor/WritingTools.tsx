import { tr, uiLabel } from '../../../i18n/index.ts';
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
        <Popup {...loc} title={tr('editor.editing2')} owner={owner} dismiss={() => menu(undefined)}>
          <button disabled={disabled} onClick={() => clipboard('cut')}>
            {tr('editor.cut')}
          </button>
          <button onClick={() => clipboard('copy')}>{tr('editor.copy')}</button>
          <button disabled={disabled} onClick={() => clipboard('paste')}>
            {tr('editor.paste')}
          </button>
          <button disabled={disabled} onClick={() => clipboard('plain')}>
            {tr('editor.pasteAsPlainText')}
          </button>
          <button disabled={disabled} onClick={() => format(v, 'link')}>
            {tr('editor.insertLink')}
          </button>
          <button
            disabled={disabled || !selectedFence(v.state)}
            onClick={() => v.dom.dispatchEvent(new CustomEvent('code-action', { detail: 'format' }))}
          >
            {tr('editor.formatCode')}
          </button>
          <button onClick={() => open('find')}>{tr('editor.findInNote')}</button>
          <button onClick={focus}>{tr('editor.toggleFocusMode')}</button>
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
              {uiLabel(name)}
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
              {uiLabel(name)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export { writingPlugin, codeIndent } from './writingCommands.ts';
