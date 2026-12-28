import { LocationActions } from '../workspace/Workbench.tsx';
import { useState } from 'react';
import {
  FileText,
  Star,
  BookOpen,
  Columns2,
  History,
  Code2,
  PencilLine,
  Save,
  Ellipsis,
  Check,
} from 'lucide-react';
import type { EditorMode } from '../../../shared/workbench.ts';
import { Popup } from '../../ui/Popup.tsx';

const modes = [
  ['即时预览', PencilLine],
  ['源码', Code2],
  ['分栏', Columns2],
  ['阅读', BookOpen],
] as const;
export function NoteHeader({
  fromSelection,
  share,
  path,
  dirty,
  busy,
  blocked,
  favorite,
  star,
  mode,
  change,
  history,
  save,
}: {
  fromSelection?: () => void;
  share?: () => void;
  path: string;
  dirty: boolean;
  busy: boolean;
  blocked: boolean;
  favorite: boolean;
  star: () => void;
  mode: EditorMode;
  change: (mode: EditorMode) => void;
  history: () => void;
  save: () => void;
}) {
  const [menu, show] = useState<{ x: number; y: number; owner: Document }>();
  const md = /\.md$/i.test(path),
    label = favorite ? '取消收藏' : '添加到收藏';
  const segments = path.split('/'),
    name = segments.pop()!.replace(/\.(md|canvas)$/i, '');
  return (
    <div className="note-toolbar">
      <div
        className="note-label"
        title={path}
        onContextMenu={(e) => {
          e.preventDefault();
          show({ x: e.clientX, y: e.clientY, owner: e.currentTarget.ownerDocument });
        }}
      >
        <FileText size={15} />
        {!!segments.length && <span className="note-path">{segments.join(' / ')} /</span>}
        <h1 title={path}>{name}</h1>
        {dirty && <span className="dirty-dot" aria-label="未保存" />}
      </div>
      <div className="note-actions">
        <button
          type="button"
          className="icon-button note-star"
          title={label}
          aria-label={favorite ? '取消收藏当前笔记' : '收藏当前笔记'}
          aria-pressed={favorite}
          disabled={busy}
          onClick={star}
        >
          <Star size={17} />
        </button>
        {md && (
          <div className="segmented" aria-label="显示模式">
            {modes.map(([name, Icon]) => (
              <button
                type="button"
                key={name}
                title={name}
                aria-label={name}
                aria-pressed={mode === name}
                onClick={() => change(name)}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>
        )}
        {md && (
          <button
            type="button"
            className="icon-button note-history"
            title="版本历史"
            aria-label="版本历史"
            disabled={busy}
            onClick={history}
          >
            <History size={17} />
          </button>
        )}
        <button
          type="button"
          className="button primary note-save"
          aria-label="保存"
          title="保存"
          disabled={busy || !dirty || blocked}
          onClick={save}
        >
          <Save size={16} />
          <span>保存</span>
        </button>
        <button
          className="icon-button note-more"
          title="更多笔记操作"
          aria-label="更多笔记操作"
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            show({ x: box.right - 202, y: box.bottom + 3, owner: e.currentTarget.ownerDocument });
          }}
        >
          <Ellipsis size={17} />
        </button>
      </div>
      {menu && (
        <Popup {...menu} title="笔记操作" dismiss={() => show(undefined)}>
          {md && fromSelection && (
            <button role="menuitem" disabled={busy} onClick={fromSelection}>
              选区新建独立任务
            </button>
          )}
          {md && share && (
            <button role="menuitem" disabled={busy} onClick={share}>
              打印、复制与导出
            </button>
          )}
          <LocationActions path={path} />
          <button role="menuitem" disabled={busy} onClick={star}>
            <Star />
            {label}
          </button>
          {md &&
            modes.map(([name, Icon]) => (
              <button role="menuitem" key={name} onClick={() => change(name)}>
                <Icon />
                {name}
                {mode === name && <Check />}
              </button>
            ))}
          {md && (
            <button role="menuitem" disabled={busy} onClick={history}>
              <History />
              版本历史
            </button>
          )}
          <button role="menuitem" disabled={busy || blocked || !dirty} onClick={save}>
            <Save />
            保存
          </button>
        </Popup>
      )}
    </div>
  );
}
