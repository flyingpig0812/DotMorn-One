import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useLocal } from '../../lib/local.ts';
import { attachmentType } from '../../../shared/file-management.ts';
import { searchFolderPrefix, searchText } from '../../../shared/knowledge.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { guardSearchEnter, navigationTrace } from '../workspace/navigation.ts';
import {
  Bookmark,
  ChevronDown,
  ChevronLeft,
  Ellipsis,
  ListFilter,
  Trash2,
  Clock3,
  FileText,
  Hash,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { IndexState, SearchResult } from '../../../shared/contracts.ts';

function highlight(text: string, key: string) {
  const i = text.toLowerCase().indexOf(key.toLowerCase());
  return !key || i < 0 ? (
    text
  ) : (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + key.length)}</mark>
      {text.slice(i + key.length)}
    </>
  );
}
export function SearchDialog({
  initialTag,
  recent,
  index,
  close,
  open,
}: {
  initialTag: string;
  recent: string[];
  index: IndexState | null;
  close: () => void;
  open: (path: string, line?: number, revision?: string) => void;
}) {
  const [field, scope] = useState('全部'),
    [dir, folder] = useState(''),
    [limit, more] = useState(50),
    [total, count] = useState(0);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState(initialTag);
  const [kind, type] = useState('笔记'),
    [sort, order] = useState('相关性');
  type Filter = {
    query: string;
    tag: string;
    dir: string;
    field: string;
    sort: string;
    kind: string;
    name?: string;
  };
  const key = index?.root || '';
  const [history, keep] = useLocal<Filter[]>('queries:' + key, []),
    [saved, remember] = useLocal<Filter[]>('savedQueries:' + key, []),
    [record, recording] = useLocal('recordQueries:' + key, true);
  const [filters, setFilters] = useState(false);
  const [panel, setPanel] = useState<'menu' | 'save' | 'history' | 'saved' | 'clear' | null>(null);
  const [warn, say] = useState('');
  const folderPrefix = searchFolderPrefix(dir);
  const activePrefix = useRef(folderPrefix);
  activePrefix.current = folderPrefix;
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const current = { query, tag, dir, field, sort, kind };
  const filterCount = [
    kind !== '笔记',
    sort !== '相关性',
    dir,
    kind === '笔记' && field !== '全部',
    kind === '笔记' && tag,
  ].filter(Boolean).length;
  const showRecent = !query.trim() && !filterCount;
  const entries = panel === 'saved' ? saved : history;
  function dismiss() {
    setPanel(null);
    input.current?.focus();
  }
  function select(f: Filter) {
    setQuery(f.query);
    setTag(f.tag);
    folder(f.dir);
    scope(f.field);
    order(f.sort);
    type(f.kind);
    dismiss();
    const prefix = searchFolderPrefix(f.dir);
    if (prefix && key)
      void hostPlatform.knowledge
        .catalog(key, false)
        .then((c) => {
          if (activePrefix.current === prefix)
            say(c.files.some((x) => searchText(x.path).startsWith(prefix)) ? '' : '保存的目录可能已移动或为空');
        })
        .catch(() => {});
  }
  useEffect(() => {
    if (!panel) return;
    // 切换面板时原按钮会卸载，让 Esc 和 Tab 仍在弹窗内生效。
    if (panel !== 'save') menu.current?.querySelector<HTMLButtonElement>('.query-popover button')?.focus();
    function outside(e: PointerEvent) {
      if (!menu.current?.contains(e.target as Node)) setPanel(null);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [panel]);

  const request = useRef(0);
  const composing = useRef(false);
  const opening = useRef<string | undefined>(undefined);
  function invalidate() {
    request.current++;
    opening.current = undefined;
  }
  useLayoutEffect(() => invalidate, [key, query, tag, dir, field, kind, sort, limit]);
  function dismissSearch() {
    invalidate();
    close();
  }
  async function jump(r: SearchResult) {
    if (composing.current || opening.current === r.path) {
      navigationTrace('duplicate');
      return;
    }
    const id = ++request.current;
    opening.current = r.path;
    navigationTrace('request');
    let line = r.line;
    let revision: string | undefined;
    if (line && query) {
      const n = await hostPlatform.vault.read(r.path).catch(() => null);
      if (id !== request.current) {
        navigationTrace('stale');
        return;
      }
      const needle = query.trim().normalize('NFKC').toLowerCase();
      const num =
        n?.text.split(/\r?\n/).findIndex((l) => l.normalize('NFKC').toLowerCase().includes(needle)) ?? -1;
      if (num < 0) {
        opening.current = undefined;
        say('匹配内容已变化，请重新搜索');
        return;
      }
      line = num + 1;
      revision = n?.revision;
    }
    if (query.trim() && record && key)
      keep([current, ...history.filter((f) => JSON.stringify(f) !== JSON.stringify(current))].slice(0, 20));
    open(r.path, line, revision);
  }
  const [results, setResults] = useState<SearchResult[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const items: SearchResult[] = showRecent
    ? recent
        .filter((path) => /\.md$/i.test(path))
        .map((path) => ({
          path,
          title: path.split('/').at(-1)!.slice(0, -3),
          snippet: '',
        }))
    : results;
  const pending = !showRecent && loading;
  const position = selected < items.length ? selected : 0;
  const selectedItem = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (showRecent) return;
    let active = true;
    setLoading(true);
    setError(false);
    const timer = setTimeout(() => {
      async function search() {
        if (kind === '笔记') return hostPlatform.knowledge.query(query, tag, field, dir, limit, sort);
        if (!key) return { items: [], total: 0 };
        const files = (await hostPlatform.knowledge.catalog(key, false)).files;
        const needle = searchText(query.trim());
        const times = new Map(files.map((x) => [x.path, x.modified]));
        const items: SearchResult[] = files
          .filter((f) => {
            const include = kind === '白板' ? /\.canvas$/i.test(f.path)
              : kind === '数据库' ? /\.base$/i.test(f.path) : !!attachmentType(f.path);
            if (!include) return false;
            const path = searchText(f.path);
            return path.includes(needle) && path.startsWith(folderPrefix);
          })
          .map((f) => ({
            path: f.path,
            title: f.path.split('/').at(-1)!,
            snippet: tr('interfaceText.fileSummary', {kib: Math.ceil(f.size / 1024)}),
          }));
        items.sort(
          (a, b) =>
            (sort === '修改时间' ? (times.get(b.path) ?? 0) - (times.get(a.path) ?? 0) : 0) ||
            a.path.localeCompare(b.path, 'zh-CN'),
        );
        return { items: items.slice(0, limit), total: items.length };
      }
      search()
        .then(({ items, total }) => {
          if (!active) return;
          setResults(items);
          count(total);
          setSelected(0);
        })
        .catch(() => {
          if (active) {
            setResults([]);
            setError(true);
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
      void hostPlatform.library.cancelSearch();
    };
  }, [showRecent, query, tag, field, dir, folderPrefix, kind, sort, limit, index?.revision, index?.indexing, index?.root]);

  useEffect(() => {
    selectedItem.current?.scrollIntoView({ block: 'nearest' });
  }, [selected, results, showRecent]);

  useEffect(() => {
    more(50);
    setSelected(0);
    say('');
  }, [field, dir, tag, query, kind, sort]);

  return (
    <div className="modal-layer">
      <section
        className="modal search-modal note-search"
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-title"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          if (panel) dismiss();
          else if (filters) {
            setFilters(false);
            input.current?.focus();
          } else dismissSearch();
        }}
      >
        <div className="search-heading">
          <h2 id="search-title">{tr('knowledge.searchNotes')}</h2>
          <button type="button" className="icon-button" aria-label={tr('knowledge.closeSearch')} onClick={dismissSearch}>
            <X size={18} />
          </button>
        </div>
        <div className="search-field">
          <div className="query-box">
            <Search size={17} />
            <input
              autoFocus
              ref={input}
              maxLength={256}
              aria-label={tr('knowledge.query')}
              placeholder={tr('knowledge.searchTitlesPathsOrContent')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onFocus={() => setPanel(null)}
              onCompositionStart={() => {
                composing.current = true;
                invalidate();
              }}
              onCompositionEnd={() => {
                composing.current = false;
              }}
              onKeyDown={(event) => {
                if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
                  navigationTrace('composition');
                  event.stopPropagation();
                  return;
                }
                if (pending || !items.length) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const offset = event.key === 'ArrowDown' ? 1 : -1;
                  setSelected((position + offset + items.length) % items.length);
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  event.stopPropagation();
                  if (event.repeat) {
                    navigationTrace('duplicate');
                    return;
                  }
                  guardSearchEnter(event.currentTarget.ownerDocument.defaultView ?? window);
                  void jump(items[position]);
                }
              }}
            />
          </div>
          <button
            className="query-trigger"
            aria-expanded={filters}
            aria-controls="query-filters"
            data-active={filterCount > 0}
            onClick={() => {
              setFilters(!filters);
              input.current?.focus();
            }}
          >
            <ListFilter size={16} />
            {tr('knowledge.filter')}{filterCount > 0 && ' ' + filterCount}
            <ChevronDown size={14} />
          </button>
          <div
            className="query-tools"
            ref={menu}
            onBlur={(e) => {
              if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setPanel(null);
            }}
          >
            <button
              className="query-trigger"
              aria-label={tr('knowledge.moreSearchActions')}
              title={tr('knowledge.moreSearchActions')}
              aria-expanded={!!panel}
              onClick={() => setPanel(panel ? null : 'menu')}
            >
              <Ellipsis size={18} />
            </button>
            {panel && (
              <div className="query-popover" role="group" aria-label={tr('knowledge.searchActions')}>
                {panel === 'menu' ? (
                  <>
                    <button onClick={() => setPanel('save')}>
                      <Bookmark size={16} />
                      {tr('knowledge.saveCurrentSearch')}
                    </button>
                    <button onClick={() => setPanel('history')}>
                      <Clock3 size={16} />
                      {tr('knowledge.searchHistory')}
                    </button>
                    <button onClick={() => setPanel('saved')}>
                      <Star size={16} />
                      {tr('knowledge.savedSearches')}
                    </button>
                    <label>
                      <input type="checkbox" checked={record} onChange={(e) => recording(e.target.checked)} />
                      {tr('knowledge.keepSearchHistoryForThisVault')}
                    </label>
                    <button disabled={!history.length} onClick={() => setPanel('clear')}>
                      <Trash2 size={16} />
                      {tr('knowledge.clearSearchHistory')}
                    </button>
                  </>
                ) : (
                  <>
                    <button className="query-back" onClick={() => setPanel('menu')}>
                      <ChevronLeft size={15} />
                      {
                        {
                          save: tr('knowledge.saveCurrentSearch'),
                          history: tr('knowledge.searchHistory'),
                          saved: tr('knowledge.savedSearches'),
                          clear: tr('knowledge.clearSearchHistory'),
                        }[panel]
                      }
                    </button>
                    {panel === 'save' ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const name = String(new FormData(e.currentTarget).get('name')).trim();
                          if (name && remember([{ ...current, name }, ...saved.filter((f) => f.name !== name)]))
                            setPanel('saved');
                          else if (name) say('无法保存搜索，请检查本机存储。');
                        }}
                      >
                        <input
                          autoFocus
                          name="name"
                          aria-label={tr('knowledge.searchName')}
                          placeholder={tr('knowledge.enterASearchName')}
                          required
                          pattern=".*\S.*"
                          title={tr('knowledge.enterANameForThisSearch')}
                        />
                        <button className="button primary">{tr('knowledge.saveSearch')}</button>
                      </form>
                    ) : panel === 'clear' ? (
                      <>
                        <p>{tr('knowledge.clearSearchHistoryForThisVaultSaved')}</p>
                        <div className="query-confirm">
                          <button className="button" onClick={dismiss}>
                            {tr('common.cancel')}
                          </button>
                          <button
                            className="button"
                            onClick={() => {
                              keep([]);
                              dismiss();
                            }}
                          >
                            {tr('knowledge.confirmClear')}
                          </button>
                        </div>
                      </>
                    ) : !entries.length ? (
                      <p>{panel === 'saved' ? tr('knowledge.noSavedSearches') : tr('knowledge.noSearchHistory')}</p>
                    ) : (
                      entries.map((f, i) => (
                        <div className="query-entry" key={i}>
                          <button onClick={() => select(f)} title={f.name || f.query}>
                            {f.name || f.query} · {uiLabel(f.kind)}
                          </button>
                          <button
                            aria-label={tr('background.remove') + ' ' + (f.name || f.query)}
                            onClick={() => {
                              const next = entries.filter((_, j) => j !== i);
                              if (panel === 'saved') remember(next);
                              else keep(next);
                              menu.current?.querySelector<HTMLButtonElement>('.query-back')?.focus();
                            }}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="query-body">
          {filters && (
            <div id="query-filters">
              <label>
                {tr('knowledge.searchScope')}
                <select disabled={kind !== '笔记'} value={field} onChange={(e) => scope(e.target.value)}>
                  {['全部', '标题', '正文', '路径'].map((t) => (
                    <option key={t} value={t}>{uiLabel(t)}</option>
                  ))}
                </select>
              </label>
              <label>
                {tr('knowledge.fileType')}
                <select value={kind} onChange={(e) => type(e.target.value)}>
                  {['笔记', '白板', '数据库', '附件'].map((t) => (
                    <option key={t} value={t}>{uiLabel(t)}</option>
                  ))}
                </select>
              </label>
              <label>
                {tr('knowledge.restrictToFolder')}
                <input placeholder={tr('knowledge.folderAndSubfolders')} value={dir} onChange={(e) => folder(e.target.value)} />
              </label>
              <label>
                {tr('knowledge.requiredTags')}
                <input
                  disabled={kind !== '笔记'}
                  placeholder={tr('knowledge.separateTagsWithSpaces')}
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                />
              </label>
              <label>
                {tr('knowledge.sortResults')}
                <select value={sort} onChange={(e) => order(e.target.value)}>
                  {['相关性', '目录', '修改时间'].map((t) => (
                    <option key={t} value={t}>{uiLabel(t)}</option>
                  ))}
                </select>
              </label>
              <button
                className="button"
                onClick={() => {
                  scope('全部');
                  type('笔记');
                  folder('');
                  setTag('');
                  order('相关性');
                  input.current?.focus();
                }}
              >
                {tr('knowledge.resetFilters')}
              </button>
            </div>
          )}
          {kind !== '笔记' && <small>{tr('knowledge.searching')}{uiLabel(kind)}{tr('knowledge.byNameAndPathOnlyTagAnd')}</small>}
          {warn && <small role="alert">{uiMessage(warn)}</small>}
          {tag && kind === '笔记' && !filters && (
            <button className="button" aria-label={tr('knowledge.clearTags') + ' ' + tag} onClick={() => setTag('')}>
              <Hash size={14} />
              {tag}
              <X size={14} />
            </button>
          )}
          {!showRecent && index?.indexing && <small>{tr('knowledge.indexingIsIncompleteSomeResultsMayBe')}</small>}
          <div className="search-status" aria-live="polite">
            {showRecent ? tr('knowledge.recentlyOpened') : pending ? tr('knowledge.searching2') : error ? tr('knowledge.searchFailed') : tr('database.total2') + ' ' + total + ' ' + tr('database.rows')}
          </div>
          {!showRecent && error ? (
            <p className="search-empty" role="alert">
              {tr('knowledge.tryAgainOrOpenAVault')}
            </p>
          ) : !items.length ? (
            <p className="search-empty">
              {showRecent
                ? tr('knowledge.noRecentNotesStartTypingToSearch')
                : pending || index?.indexing
                  ? tr('knowledge.lookingUpResults')
                  : tr('knowledge.noMatching') + uiLabel(kind) + '。'}
            </p>
          ) : (
            <ul className="search-results" aria-busy={pending}>
              {items.map((result, i) => (
                <li key={result.path}>
                  <button
                    ref={i === position ? selectedItem : undefined}
                    title={result.path}
                    className={'search-result' + (i === position ? ' current' : '')}
                    aria-current={i === position}
                    disabled={pending}
                    onClick={() => void jump(result)}
                  >
                    <FileText size={18} />
                    <span className="search-result-title">
                      <strong>{highlight(result.title, query.trim())}</strong>
                      {result.snippet && result.line ? (
                        <span className="search-snippet">
                          {tr('files.no')} {result.line} {tr('common.line2')}　{highlight(result.snippet, query.trim())}
                        </span>
                      ) : (
                        <small>
                          {showRecent
                            ? result.path.split('/').slice(0, -1).join(' / ') || tr('files.root')
                            : highlight(result.path, query.trim())}
                        </small>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!showRecent && !loading && total > limit && (
            <button className="button" onClick={() => more(limit + 50)}>
              {tr('database.loadMore')}
            </button>
          )}
          {!showRecent && !!index?.skipped && <small>{tr('files.found')} {index.skipped} {tr('knowledge.notesAreUnreadableAndExcluded')}</small>}
        </div>
        <footer>
          <span>{tr('knowledge.select2')}</span>
          <span>{tr('knowledge.enterOpen')}</span>
          <span>{tr('knowledge.escClose')}</span>
        </footer>
      </section>
    </div>
  );
}
