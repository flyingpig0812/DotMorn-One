import { tr, uiMessage } from '../../../i18n/index.ts';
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
    <section aria-label={tr('navigation.savedLayouts')}>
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
          aria-label={tr('navigation.layoutName')}
          placeholder={tr('navigation.layoutName')}
          value={name}
          onChange={(e) => type(e.target.value)}
        />
        <button className="button" disabled={!name.trim()}>
          {tr('navigation.saveCurrentLayout')}
        </button>
      </form>
      {error && (
        <p className="modal-error" role="alert">
          {uiMessage(error)}
        </p>
      )}
      <p className="pref-help">{tr('navigation.layoutsAreStoredPerVaultSwitchingCloses')}</p>
      {layouts.map((l) => (
        <div className="saved-layout-row" key={l.name}>
          <strong>
            {l.name}
            <small>
              {l.session.tabs.length} {tr('navigation.mainTabs')} {l.panes.groups.length} {tr('navigation.editorGroups')}
            </small>
          </strong>
          <button className="button" type="button" aria-label={tr('navigation.switchTo') + ' ' + l.name} onClick={() => load(l)}>
            {tr('navigation.switch')}
          </button>
          <button
            className="button"
            type="button"
            aria-label={tr('navigation.removeLayout') + ' ' + l.name}
            onClick={() => store(layouts.filter((t) => t !== l))}
          >
            {tr('background.remove')}
          </button>
        </div>
      ))}
    </section>
  );
}
