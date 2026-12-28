import { platform as hostPlatform } from '../../../platform/index.ts';
import { useLocal } from '../../lib/local.ts';
import { attachmentType } from '../../../shared/file-management.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { guardSearchEnter, navigationTrace } from '../workspace/navigation.ts';
import {
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  Ellipsis,
  ListFilter,
  Trash2,
  Clock3,
  FileText,
  Hash,
  LayoutGrid,
  Link2,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { Backlink, IndexState, NoteChoice, SearchResult, TagCount } from '../../../shared/contracts.ts';

export function TagList({ tags, choose }: { tags: TagCount[]; choose: (tag: string) => void }) {
  if (!tags.length) return null;
  return (
    <section className="tag-section" aria-label="标签">
      <div className="knowledge-heading">
        <Hash size={15} />
        <span>标签</span>
      </div>
      <ul className="knowledge-list">
        {tags.map(({ tag, count }) => (
          <li key={tag}>
            <button className="knowledge-row" onClick={() => choose(tag)}>
              <span>{tag}</span>
              <small>{count}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function QuickAccessPanel({
  favorites,
  recent,
  active,
  busy,
  open,
  toggleFavorite,
}: {
  favorites: string[];
  recent: string[];
  active?: string;
  busy: boolean;
  open: (path: string) => void;
  toggleFavorite: (path: string) => void;
}) {
  function rows(paths: string[], group: 'favorites' | 'recent') {
    return paths.length ? (
      <ul className="knowledge-list quick-access-list">
        {paths.map((path) => {
          const title = path
            .split('/')
            .at(-1)!
            .replace(/\.(md|canvas)$/iu, '');
          const parent = path.includes('/') ? path.split('/').slice(0, -1).join(' / ') : path;
          const favorite = group === 'favorites' || favorites.includes(path);
          const Icon = /\.canvas$/iu.test(path) ? LayoutGrid : FileText;
          return (
            <li key={path} className="quick-access-row">
              <button
                type="button"
                className="knowledge-row"
                title={path}
                aria-current={path === active ? 'page' : undefined}
                disabled={busy}
                onClick={() => open(path)}
              >
                <span>
                  <Icon size={14} />
                  {title}
                </span>
                <small>{parent}</small>
              </button>
              <button
                type="button"
                className={'icon-button quick-access-star' + (favorite ? ' is-favorite' : '')}
                aria-label={(favorite ? '取消收藏 ' : '收藏 ') + path}
                aria-pressed={favorite}
                disabled={busy}
                title={favorite ? '取消收藏' : '收藏'}
                onClick={() => toggleFavorite(path)}
              >
                <Star size={15} />
              </button>
            </li>
          );
        })}
      </ul>
    ) : (
      <p className="side-empty">
        {group === 'favorites' ? '还没有收藏的笔记。可在文件操作菜单中收藏。' : '打开过的笔记会显示在这里。'}
      </p>
    );
  }

  return (
    <section className="quick-access-panel" aria-label="快捷入口">
      <div className="side-heading">
        <Bookmark size={16} />
        <span>快捷入口</span>
      </div>
      <div className="quick-access-scroll">
        <section aria-label="收藏笔记">
          <div className="knowledge-heading">
            <Star size={14} />
            <span>收藏</span>
            <small>{favorites.length}</small>
          </div>
          {rows(favorites, 'favorites')}
        </section>
        <section aria-label="最近打开">
          <div className="knowledge-heading">
            <Clock3 size={14} />
            <span>最近打开</span>
            <small>{recent.length}</small>
          </div>
          {rows(recent, 'recent')}
        </section>
      </div>
    </section>
  );
}

export function BacklinkList({ links, open }: { links: Backlink[]; open: (link: Backlink) => void }) {
  return (
    <section className="backlink-section" aria-label="反向链接">
      <div className="knowledge-heading">
        <Link2 size={16} />
        <span>反向链接</span>
        <small>{links.length}</small>
      </div>
      {links.length > 0 ? (
        <ul className="knowledge-list">
          {links.map((link) => (
            <li key={link.path}>
              <button
                className="knowledge-row result-title"
                onClick={() => open(link)}
                title={link.path + ':' + link.line}
              >
                <span>{link.title}</span>
                <small>{link.path}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="side-empty">暂无引用。</p>
      )}
    </section>
  );
}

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
    if (f.dir && key)
      void hostPlatform.knowledge
        .catalog(key, false)
        .then((c) => say(c.files.some((x) => x.path.startsWith(f.dir + '/')) ? '' : '保存的目录可能已移动或为空'))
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
        const times = new Map(files.map((x) => [x.path, x.modified]));
        const items: SearchResult[] = files
          .filter(
            (f) =>
              (kind === '白板'
                ? /\.canvas$/i.test(f.path)
                : kind === '数据库'
                  ? /\.base$/i.test(f.path)
                  : !!attachmentType(f.path)) &&
              f.path.toLowerCase().includes(query.trim().toLowerCase()) &&
              (!dir || f.path.startsWith(dir + '/')),
          )
          .map((f) => ({
            path: f.path,
            title: f.path.split('/').at(-1)!,
            snippet: '文件名及路径 · ' + Math.ceil(f.size / 1024) + ' KiB',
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
  }, [showRecent, query, tag, field, dir, kind, sort, limit, index?.revision, index?.indexing, index?.root]);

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
          <h2 id="search-title">搜索笔记</h2>
          <button type="button" className="icon-button" aria-label="关闭搜索" onClick={dismissSearch}>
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
              aria-label="搜索词"
              placeholder="搜索标题、路径或正文"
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
            筛选{filterCount > 0 && ' ' + filterCount}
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
              aria-label="更多搜索操作"
              title="更多搜索操作"
              aria-expanded={!!panel}
              onClick={() => setPanel(panel ? null : 'menu')}
            >
              <Ellipsis size={18} />
            </button>
            {panel && (
              <div className="query-popover" role="group" aria-label="搜索操作">
                {panel === 'menu' ? (
                  <>
                    <button onClick={() => setPanel('save')}>
                      <Bookmark size={16} />
                      保存当前搜索
                    </button>
                    <button onClick={() => setPanel('history')}>
                      <Clock3 size={16} />
                      搜索历史
                    </button>
                    <button onClick={() => setPanel('saved')}>
                      <Star size={16} />
                      已保存的搜索
                    </button>
                    <label>
                      <input type="checkbox" checked={record} onChange={(e) => recording(e.target.checked)} />
                      保留本库搜索历史
                    </label>
                    <button disabled={!history.length} onClick={() => setPanel('clear')}>
                      <Trash2 size={16} />
                      清空搜索历史
                    </button>
                  </>
                ) : (
                  <>
                    <button className="query-back" onClick={() => setPanel('menu')}>
                      <ChevronLeft size={15} />
                      {
                        {
                          save: '保存当前搜索',
                          history: '搜索历史',
                          saved: '已保存的搜索',
                          clear: '清空搜索历史',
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
                          aria-label="搜索名称"
                          placeholder="输入搜索名称"
                          required
                          pattern=".*\S.*"
                          title="请输入搜索名称"
                        />
                        <button className="button primary">保存搜索</button>
                      </form>
                    ) : panel === 'clear' ? (
                      <>
                        <p>确认清空本库搜索历史？已保存的搜索会保留。</p>
                        <div className="query-confirm">
                          <button className="button" onClick={dismiss}>
                            取消
                          </button>
                          <button
                            className="button"
                            onClick={() => {
                              keep([]);
                              dismiss();
                            }}
                          >
                            确认清空
                          </button>
                        </div>
                      </>
                    ) : !entries.length ? (
                      <p>{panel === 'saved' ? '暂无已保存的搜索' : '暂无搜索历史'}</p>
                    ) : (
                      entries.map((f, i) => (
                        <div className="query-entry" key={i}>
                          <button onClick={() => select(f)} title={f.name || f.query}>
                            {f.name || f.query} · {f.kind}
                          </button>
                          <button
                            aria-label={'移除 ' + (f.name || f.query)}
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
                搜索范围
                <select disabled={kind !== '笔记'} value={field} onChange={(e) => scope(e.target.value)}>
                  {['全部', '标题', '正文', '路径'].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                文件类型
                <select value={kind} onChange={(e) => type(e.target.value)}>
                  {['笔记', '白板', '数据库', '附件'].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                限定目录
                <input placeholder="目录（含子目录）" value={dir} onChange={(e) => folder(e.target.value)} />
              </label>
              <label>
                必选标签
                <input
                  disabled={kind !== '笔记'}
                  placeholder="多个标签以空格分隔"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                />
              </label>
              <label>
                结果排序
                <select value={sort} onChange={(e) => order(e.target.value)}>
                  {['相关性', '目录', '修改时间'].map((t) => (
                    <option key={t}>{t}</option>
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
                重置筛选
              </button>
            </div>
          )}
          {kind !== '笔记' && <small>当前搜索{kind}的文件名和路径，不使用标签和正文筛选。</small>}
          {warn && <small role="alert">{warn}</small>}
          {tag && kind === '笔记' && !filters && (
            <button className="button" aria-label={'清除标签 ' + tag} onClick={() => setTag('')}>
              <Hash size={14} />
              {tag}
              <X size={14} />
            </button>
          )}
          {!showRecent && index?.indexing && <small>索引尚未完成，当前结果可能不完整。</small>}
          <div className="search-status" aria-live="polite">
            {showRecent ? '最近打开' : pending ? '正在搜索…' : error ? '搜索失败' : '共 ' + total + ' 条'}
          </div>
          {!showRecent && error ? (
            <p className="search-empty" role="alert">
              请重新输入或打开笔记库。
            </p>
          ) : !items.length ? (
            <p className="search-empty">
              {showRecent
                ? '暂无最近打开的笔记，输入关键词开始搜索。'
                : pending || index?.indexing
                  ? '正在检索…'
                  : '没有找到符合条件的' + kind + '。'}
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
                          第 {result.line} 行　{highlight(result.snippet, query.trim())}
                        </span>
                      ) : (
                        <small>
                          {showRecent
                            ? result.path.split('/').slice(0, -1).join(' / ') || '根目录'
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
              加载更多
            </button>
          )}
          {!showRecent && !!index?.skipped && <small>有 {index.skipped} 篇笔记暂不可读取，未纳入搜索。</small>}
        </div>
        <footer>
          <span>↑ ↓ 选择</span>
          <span>Enter 打开</span>
          <span>Esc 关闭</span>
        </footer>
      </section>
    </div>
  );
}

export function LinkChoices({
  options,
  close,
  open,
}: {
  options: NoteChoice[];
  close: () => void;
  open: (path: string) => void;
}) {
  return (
    <div className="modal-layer">
      <section
        className="modal search-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
        }}
      >
        <div className="search-heading">
          <h2 id="link-title">选择同名笔记</h2>
          <button type="button" autoFocus className="icon-button" aria-label="关闭候选列表" onClick={close}>
            <X size={17} />
          </button>
        </div>
        <ul className="search-results">
          {options.map((option) => (
            <li key={option.path}>
              <button className="search-result" onClick={() => open(option.path)}>
                <span className="search-result-title">
                  <strong>{option.title}</strong>
                  <small>{option.path}</small>
                  <ArrowUpRight size={14} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
