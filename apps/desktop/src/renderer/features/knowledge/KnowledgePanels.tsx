import { ArrowUpRight, Bookmark, Clock3, FileText, Hash, LayoutGrid, Link2, Star, X } from 'lucide-react';
import type { Backlink, NoteChoice, TagCount } from '../../../shared/contracts.ts';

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

export { SearchDialog } from './SearchDialog.tsx';
