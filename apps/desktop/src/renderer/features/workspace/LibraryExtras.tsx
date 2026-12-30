import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useState } from 'react';
import { attachmentType } from '../../../shared/file-management.ts';
import type { Entry, NoteChoice } from '../../../shared/contracts.ts';
import { expandTemplate, wikiResolver } from '../../../shared/knowledge.ts';
import { fileReferences } from '../../../shared/markdown-knowledge.ts';
import { useLocal } from '../../lib/local.ts';
import { Popup } from '../../ui/Popup.tsx';

import {
  FolderOpen,
  FolderPlus,
  Ellipsis,
  X,
  Folder,
  ArrowLeft,
  LogOut,
  RefreshCw,
  Pause,
  Play,
  Square,
  Copy,
  Settings2,
} from 'lucide-react';
import type { Progress, Action } from '../../../shared/background.ts';

export function Recent({
  choose,
  dismiss,
  x,
  y,
  current,
  close,
  settings,
  create,
}: {
  choose: (root?: string) => void;
  dismiss: () => void;
  x: number;
  y: number;
  current: import('../../../shared/contracts.ts').Workspace | null;
  close: (remove: boolean) => void;
  settings: () => void;
  create: (name: string) => void;
}) {
  const [list, show] = useState<string[]>([]),
    [missing, unavailable] = useState<string[]>([]);
  const [job, set] = useState<Progress>(),
    [mode, change] = useState<'list' | 'more' | 'new'>('list');
  const [name, edit] = useState('我的笔记'),
    [error, warn] = useState('');
  const id = current?.jobId;
  useEffect(() => {
    void hostPlatform.workspace.recentVaults().then(show);
    void hostPlatform.workspace.unavailableLibraries().then(unavailable);
    if (!id) return;
    void hostPlatform.library.background(id, Number.MAX_SAFE_INTEGER).then((s) => set(s?.job));
    const sync = (e: Event) => {
      const j = (e as CustomEvent<Progress>).detail;
      if (j.id === id) set(j);
    };
    window.addEventListener('library-progress', sync);
    return () => window.removeEventListener('library-progress', sync);
  }, [id]);
  const act = (a: Action) => id && void hostPlatform.library.background(id, Number.MAX_SAFE_INTEGER, a);
  const active = job?.state === '进行中' || job?.state === '已暂停';
  const back = (
    <button
      role="menuitem"
      onClick={(e) => {
        e.stopPropagation();
        change('list');
      }}
    >
      <ArrowLeft size={15} />
      {tr('mcp.back')}
    </button>
  );
  return (
    <Popup kind="recent" title={tr('navigation.recentVaults')} x={x} y={y - 430} dismiss={dismiss}>
      {mode === 'new' ? (
        <>
          {back}
          <form
            className="library-create"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) {
                dismiss();
                create(name.trim());
              }
            }}
          >
            <input
              className="field"
              aria-label={tr('common.newVaultName')}
              value={name}
              onChange={(e) => edit(e.target.value)}
            />
            <button disabled={!name.trim()} onClick={(e) => e.stopPropagation()}>
              {tr('common.chooseLocationAndCreate')}
            </button>
          </form>
        </>
      ) : mode === 'more' && current && id ? (
        <>
          {back}
          <button
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              void hostPlatform.workspace
                .libraryFolder(id)
                .then(dismiss)
                .catch(() => warn('目录不可用'));
            }}
          >
            <FolderOpen size={15} />
            {tr('navigation.openInFileManager')}
          </button>
          <button role="menuitem" onClick={() => void hostPlatform.shell.copyCode(current.root)}>
            <Copy size={15} />
            {tr('navigation.copyFolderPath')}
          </button>
          <hr />
          <button role="menuitem" disabled={active} onClick={() => act('检查')}>
            <RefreshCw size={15} />
            {tr('navigation.rescanFolder')}
          </button>
          {active && (
            <>
              <button role="menuitem" onClick={() => act(job.state === '已暂停' ? '继续' : '暂停')}>
                {job.state === '已暂停' ? <Play size={15} /> : <Pause size={15} />}
                {job.state === '已暂停' ? tr('background.resume') : tr('background.pause')} {tr('background.backgroundJobs')}
              </button>
              <button role="menuitem" onClick={() => act('取消')}>
                <Square size={15} />
                {tr('navigation.stopBackgroundJobs')}
              </button>
            </>
          )}
          <button role="menuitem" onClick={settings}>
            <Settings2 size={15} />
            {tr('navigation.indexingPerformance')}
          </button>
          <hr />
          <button role="menuitem" onClick={() => close(false)}>
            <LogOut size={15} />
            {tr('navigation.closeVault')}
          </button>
          <button role="menuitem" className="danger" title={tr('navigation.keepOriginalFiles')} onClick={() => close(true)}>
            <X size={15} />
            {tr('navigation.closeAndRemoveFromList')}
          </button>
        </>
      ) : (
        <>
          <button role="menuitem" onClick={() => choose()}>
            <FolderOpen size={15} />
            {tr('navigation.openLocalFolder')}
          </button>
          <button
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              change('new');
            }}
          >
            <FolderPlus size={15} />
            {tr('navigation.newVault')}
          </button>
          {current && (
            <>
              <hr />
              <small className="library-caption">{tr('settings.currentVault')}</small>
              <button
                className="library-current"
                title={current.root}
                role="menuitem"
                aria-label={tr('navigation.currentVaultActions')}
                onContextMenu={(e) => {
                  e.preventDefault();
                  change('more');
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  change('more');
                }}
              >
                <Folder size={16} />
                <span>
                  {current.name}
                  <small>{current.root}</small>
                  {job && (
                    <small>
                      {uiLabel(job.phase)} · {uiLabel(job.state)} · {job.found.toLocaleString(displayLocale())} {tr('background.files')}
                    </small>
                  )}
                </span>
                <Ellipsis size={16} />
              </button>
            </>
          )}
          <hr />
          <small className="library-caption">{tr('navigation.recentVaults')}</small>
          {list
            .filter((r) => r !== current?.root)
            .map((root) => (
              <div key={root} className="recent-row">
                <button
                  role="menuitem"
                  disabled={missing.includes(root)}
                  title={root}
                  onClick={() => choose(root)}
                >
                  {root.split(/[\\/]/).pop() || root}
                  {missing.includes(root) ? ' ' + tr('navigation.unavailable') : ''}
                  <small>{root}</small>
                </button>
                <button
                  aria-label={tr('navigation.removeFromList')}
                  title={tr('navigation.removeFromList')}
                  onClick={(e) => {
                    e.stopPropagation();
                    void hostPlatform.workspace
                      .recentVaults(root)
                      .then(show)
                      .catch(() => warn('移除失败'));
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          {!list.some((r) => r !== current?.root) && <small className="library-caption">{tr('navigation.noOtherVaults')}</small>}
          {current && (
            <>
              <hr />
              <button role="menuitem" onClick={() => close(false)}>
                <LogOut size={15} />
                {tr('navigation.closeCurrentVault')}
              </button>
            </>
          )}
        </>
      )}
      {error && <small role="alert">{uiMessage(error)}</small>}
    </Popup>
  );
}

export function Outgoing({
  path,
  text,
  notes,
  entries,
  open,
  choose,
  repair,
  jump,
}: {
  jump: (from: number, to: number) => void;
  path: string;
  text: string;
  notes: NoteChoice[];
  entries: Entry[];
  open: (p: string) => void;
  choose: (n: NoteChoice[]) => void;
  repair: () => void;
}) {
  const extra: NoteChoice[] = [];
  const collect = (list: Entry[]) =>
    list.forEach((e) => {
      if (e.children) collect(e.children);
      else if (!/\.md$/i.test(e.path)) extra.push({ title: e.name, path: e.path });
    });
  collect(entries);
  const resolve = wikiResolver([...notes, ...extra]);
  const links = fileReferences(text)
    .filter((l) => !/^([a-z]+:|#)/i.test(l.target))
    .sort((a, b) => a.from - b.from);
  const grouped = new Map<string, { label: string; matches: NoteChoice[]; refs: typeof links }>();
  const byPath = new Map<string, NoteChoice[]>();
  for (const note of [...notes, ...extra]) {
    const key = note.path.toLocaleLowerCase();
    const items = byPath.get(key) ?? [];
    items.push(note);
    byPath.set(key, items);
  }
  for (const l of links) {
    let target = l.target.split('#')[0],
      matches: NoteChoice[] = [];
    if (l.kind === 'wiki') matches = resolve(target);
    else
      try {
        // 逐段规范化相对路径，越出笔记库、无效编码和歧义目标不能合并。
        const parts = path.split('/').slice(0, -1);
        const relative = decodeURIComponent(target.split('?')[0]);
        if (relative.startsWith('/') || relative.includes('\\')) throw Error();
        for (const part of relative.split('/')) {
          if (part === '..') {
            if (!parts.length) throw Error();
            parts.pop();
          } else if (part && part !== '.') parts.push(part);
        }
        target = parts.join('/');
        matches = byPath.get(target.toLocaleLowerCase()) ?? [];
      } catch {}
    const key = matches.length === 1 ? 'path:' + matches[0].path : 'ref:' + l.from;
    const group = grouped.get(key) ?? { label: target, matches, refs: [] };
    group.refs.push(l);
    grouped.set(key, group);
  }
  return (
    <div className="outgoing">
      {[...grouped].map(([key, { label, matches, refs }]) => {
        const lines = new Map<number, number>();
        return (
          <section className="outgoing-group" key={key}>
            <button
              className="knowledge-row"
              title={matches.map((m) => m.path).join('\n') || uiLabel(label)}
              onClick={() =>
                matches.length === 1 ? open(matches[0].path) : matches.length ? choose(matches) : repair()
              }
            >
              <span>{uiLabel(label)}</span>
              <small>{matches.length === 1 ? tr('files.open') : matches.length ? tr('navigation.sameNameSelect') : tr('navigation.missingCheck')}</small>
            </button>
            <details>
              <summary>{refs.length} {tr('navigation.references')}</summary>
              {refs.map((l) => {
                const nth = (lines.get(l.line) ?? 0) + 1;
                lines.set(l.line, nth);
                return (
                  <button className="knowledge-row" key={l.from} onClick={() => jump(l.from, l.to)}>
                    {tr('files.no')} {l.line} {tr('files.rowsPage')} {nth} {tr('editor.matches')}
                  </button>
                );
              })}
            </details>
          </section>
        );
      })}
      {!links.length && <p className="side-empty">{tr('navigation.noInternalLinksInThisNote')}</p>}
      <button className="button" onClick={repair}>
        {tr('navigation.checkAndRepairBrokenLinks')}
      </button>
    </div>
  );
}

export function Templates({
  root,
  list,
  title,
  close,
  open,
  create,
  insert,
}: {
  root: string;
  list: NoteChoice[];
  title?: string;
  close: () => void;
  open: (path: string) => void;
  create: () => void;
  insert: (text: string) => void;
}) {
  const [picked, pick] = useState(list[0]?.path ?? ''),
    [body, preview] = useState('');
  const [normal, setNormal] = useLocal('template:new:' + root, ''),
    [daily, setDaily] = useLocal('template:daily:' + root, '');
  useEffect(() => {
    let active = true;
    preview('');
    if (picked)
      void hostPlatform.vault
        .read(picked)
        .then((n) => {
          if (active) preview(n?.text ?? '');
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [picked]);
  const select = (label: string, value: string, change: (s: string) => void) => (
    <label>
      {uiLabel(label)}
      <select aria-label={uiLabel(label)} value={value} onChange={(e) => change(e.target.value)}>
        <option value="">{tr('navigation.blank')}</option>
        {list.map((v) => (
          <option key={v.path} value={v.path}>
            {v.path.slice(10)}
          </option>
        ))}
        {value && !list.some((v) => v.path === value) && <option value={value}>{tr('navigation.templateUnavailableChooseAnother')}</option>}
      </select>
    </label>
  );
  const expanded = expandTemplate(body, title || '示例标题');
  return (
    <div className="modal-layer">
      <section
        className="modal prefs"
        role="dialog"
        aria-label={tr('common.manageTemplates')}
        aria-modal="true"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        <header>
          <strong>{tr('common.manageTemplates')}</strong>
          <small>Templates/</small>
        </header>
        {select('新建笔记默认模板', normal, setNormal)}
        {select('日记默认模板', daily, setDaily)}
        {select('预览模板', picked, pick)}
        <pre className="template-preview">{expanded || tr('navigation.templatesSupportAnd')}</pre>
        <div className="modal-actions">
          <button className="button" onClick={create}>
            {tr('navigation.newTemplate')}
          </button>
          <button className="button" disabled={!picked} onClick={() => open(picked)}>
            {tr('navigation.editTemplate')}
          </button>
          <button className="button" onClick={close}>
            {tr('files.close')}
          </button>
          <button className="button primary" disabled={!body || !title} onClick={() => insert(expanded)}>
            {tr('navigation.insertAtCursor')}
          </button>
        </div>
      </section>
    </div>
  );
}
