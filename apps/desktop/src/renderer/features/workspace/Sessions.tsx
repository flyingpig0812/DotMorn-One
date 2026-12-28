import { useState } from 'react';
import { readLocal, writeLocal } from '../../lib/local.ts';
import type { WorkspaceSession } from '../../../shared/workbench.ts';
import type { SavedPanes } from '../tabs/Panes.tsx';

type Named = { name: string; session: WorkspaceSession; panes: SavedPanes };

// 沿用旧版按笔记库保存的布局。布局管理在设置内展开，不接管“最近关闭”。
export function Sessions({
  root,
  session,
  panes,
  load,
}: {
  root: string;
  session: WorkspaceSession;
  panes: SavedPanes;
  load: (item: Named) => void;
}) {
  const key = 'layouts:' + root;
  const [layouts, set] = useState(() =>
    readLocal<Named[]>(key, []).filter(
      (x) => typeof x?.name === 'string' && Array.isArray(x.session?.tabs) && Array.isArray(x.panes?.groups),
    ),
  );
  const [name, type] = useState('');
  const [error, warn] = useState('');
  function store(next: Named[]) {
    if (next.length > 12 || new Blob([JSON.stringify(next)]).size > 512 * 1024 || !writeLocal(key, next)) {
      warn('保存失败，请检查空间。每个库最多 12 套布局，合计 512 KiB。');
      return;
    }
    set(next);
    type('');
    warn('');
  }
  return (
    <section aria-label="已保存的布局">
      <form
        className="saved-layout-row"
        onSubmit={(e) => {
          e.preventDefault();
          const title = name.trim();
          if (!title) return;
          if (layouts.some((x) => x.name === title)) {
            warn('已有同名布局，请换一个名称。');
            return;
          }
          store([{ name: title, session: { ...session, recent: [], favorites: [] }, panes }, ...layouts]);
        }}
      >
        <input
          maxLength={40}
          aria-label="布局名称"
          placeholder="布局名称"
          value={name}
          onChange={(e) => type(e.target.value)}
        />
        <button className="button" disabled={!name.trim()}>
          保存当前布局
        </button>
      </form>
      {error && (
        <p className="modal-error" role="alert">
          {error}
        </p>
      )}
      <p className="pref-help">布局按笔记库单独保存。切换布局会关闭设置，请先保存其他设置。</p>
      {layouts.map((l) => (
        <div className="saved-layout-row" key={l.name}>
          <strong>
            {l.name}
            <small>
              {l.session.tabs.length} 个主标签 · {l.panes.groups.length} 个编辑组
            </small>
          </strong>
          <button className="button" type="button" aria-label={'切换到 ' + l.name} onClick={() => load(l)}>
            切换
          </button>
          <button
            className="button"
            type="button"
            aria-label={'移除布局 ' + l.name}
            onClick={() => store(layouts.filter((t) => t !== l))}
          >
            移除
          </button>
        </div>
      ))}
    </section>
  );
}
