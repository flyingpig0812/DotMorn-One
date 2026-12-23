import {useLocal} from './local.ts';
import {attachmentType} from '../shared/file-management.ts';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bookmark, Clock3, FileText, Hash, LayoutGrid, Link2, Search, Star, X } from 'lucide-react';
import type { Backlink, IndexState, NoteChoice, SearchResult, TagCount } from '../shared/contracts.ts';

export function TagList({ tags, choose }: { tags: TagCount[]; choose: (tag: string) => void }) {
  if (!tags.length) return null;
  return <section className="tag-section" aria-label="标签">
    <div className="knowledge-heading"><Hash size={15} /><span>标签</span></div>
    <ul className="knowledge-list">
      {tags.map(({ tag, count }) => <li key={tag}>
        <button className="knowledge-row" onClick={() => choose(tag)}>
          <span>{tag}</span><small>{count}</small>
        </button>
      </li>)}
    </ul>
  </section>;
}

export function QuickAccessPanel({ favorites, recent, active, busy, open, toggleFavorite }: {
  favorites: string[]; recent: string[]; active?: string; busy: boolean;
  open: (path: string) => void; toggleFavorite: (path: string) => void;
}) {
  function rows(paths: string[], group: 'favorites' | 'recent') {
    return paths.length ? <ul className="knowledge-list quick-access-list">
      {paths.map((path) => {
        const title = path.split('/').at(-1)!.replace(/\.(md|canvas)$/iu, '');
        const parent = path.includes('/') ? path.split('/').slice(0, -1).join(' / ') : path;
        const favorite = group === 'favorites' || favorites.includes(path);
        const Icon = /\.canvas$/iu.test(path) ? LayoutGrid : FileText;
        return <li key={path} className="quick-access-row">
          <button type="button" className="knowledge-row" title={path} aria-current={path === active ? 'page' : undefined}
            disabled={busy} onClick={() => open(path)}>
            <span><Icon size={14} />{title}</span><small>{parent}</small>
          </button>
          <button type="button" className={'icon-button quick-access-star' + (favorite ? ' is-favorite' : '')}
            aria-label={(favorite ? '取消收藏 ' : '收藏 ') + path} aria-pressed={favorite} disabled={busy}
            title={favorite ? '取消收藏' : '收藏'} onClick={() => toggleFavorite(path)}>
            <Star size={15} />
          </button>
        </li>;
      })}
    </ul> : <p className="side-empty">{group === 'favorites' ? '还没有收藏的笔记。可在文件操作菜单中收藏。' : '打开过的笔记会显示在这里。'}</p>;
  }

  return <section className="quick-access-panel" aria-label="快捷入口">
    <div className="side-heading"><Bookmark size={16} /><span>快捷入口</span></div>
    <div className="quick-access-scroll">
      <section aria-label="收藏笔记">
        <div className="knowledge-heading"><Star size={14} /><span>收藏</span><small>{favorites.length}</small></div>
        {rows(favorites, 'favorites')}
      </section>
      <section aria-label="最近打开">
        <div className="knowledge-heading"><Clock3 size={14} /><span>最近打开</span><small>{recent.length}</small></div>
        {rows(recent, 'recent')}
      </section>
    </div>
  </section>;
}

export function BacklinkList({ links, open }: { links: Backlink[]; open: (link: Backlink) => void }) {
  return <section className="backlink-section" aria-label="反向链接">
    <div className="knowledge-heading"><Link2 size={16} /><span>反向链接</span><small>{links.length}</small></div>
    {links.length > 0 ? <ul className="knowledge-list">
      {links.map((link) => <li key={link.path}>
        <button className="knowledge-row result-title" onClick={() => open(link)} title={link.path + ':' + link.line}>
          <span>{link.title}</span><small>{link.path}</small>
        </button>
      </li>)}
    </ul> : <p className="side-empty">暂无引用。</p>}
  </section>;
}

function highlight(text:string,key:string){const i=text.toLowerCase().indexOf(key.toLowerCase());return !key||i<0?text:<>{text.slice(0,i)}<mark>{text.slice(i,i+key.length)}</mark>{text.slice(i+key.length)}</>}
export function SearchDialog({ initialTag, index, close, open }: {
  initialTag: string;
  index: IndexState | null;
  close: () => void;
  open: (path: string,line?:number) => void;
}) {
  const [field,scope]=useState('全部'),[dir,folder]=useState(''),[limit,more]=useState(80),[total,count]=useState(0);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState(initialTag);
  const [kind,type]=useState('笔记'),[sort,order]=useState('相关性');
  type Filter={query:string;tag:string;dir:string;field:string;sort:string;kind:string;name?:string};
  const key=index?.root||'';
  const [history,keep]=useLocal<Filter[]>('queries:'+key,[]),[saved,remember]=useLocal<Filter[]>('savedQueries:'+key,[]),[record,recording]=useLocal('recordQueries:'+key,true);
  const [tools,toggle]=useState(false),[warn,say]=useState('');
  const current={query,tag,dir,field,sort,kind};
  function select(f:Filter){setQuery(f.query);setTag(f.tag);folder(f.dir);scope(f.field);order(f.sort);type(f.kind);toggle(false);
    if(f.dir&&key)void window.desktop.catalog(key,false).then(c=>say(c.files.some(x=>x.path.startsWith(f.dir+'/'))?'':'保存的目录可能已移动或为空')).catch(()=>{})}
  async function jump(r:SearchResult){
    if(query&&record&&key)keep([current,...history.filter(f=>JSON.stringify(f)!==JSON.stringify(current))].slice(0,20));
    let line=r.line;
    if(line&&query){const n=await window.desktop.read(r.path).catch(()=>null);const num=n?.text.split(/\r?\n/).findIndex(l=>l.toLowerCase().includes(query.trim().toLowerCase()))??-1;
      if(num<0){say('匹配内容已变化，请重新搜索');return}line=num+1}
    open(r.path,line);
  }
  const [results, setResults] = useState<SearchResult[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const promptName=useRef<HTMLInputElement>(null);
  const selectedItem = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    const timer = setTimeout(() => {
      async function search(){
        if(kind==='笔记'&&sort==='相关性')return window.desktop.query(query,tag,field,dir,limit);
        if(!key)return {items:[],total:0};
        const files=(await window.desktop.catalog(key,false)).files;
        const times=new Map(files.map(x=>[x.path,x.modified]));
        const items:SearchResult[]=kind==='笔记'?(await window.desktop.query(query,tag,field,dir,100000)).items:
          files.filter(f=>(kind==='白板'?/\.canvas$/i.test(f.path):kind==='数据库'?/\.base$/i.test(f.path):!!attachmentType(f.path))&&
             f.path.toLowerCase().includes(query.trim().toLowerCase())&&(!dir||f.path.startsWith(dir+'/'))).map(f=>({path:f.path,title:f.path.split('/').at(-1)!,snippet:'文件名及路径 · '+Math.ceil(f.size/1024)+' KiB'}));
        items.sort((a,b)=>(sort==='修改时间'?(times.get(b.path)??0)-(times.get(a.path)??0):0)||a.path.localeCompare(b.path,'zh-CN'));
        return {items:items.slice(0,limit),total:items.length};
      }
      search().then(({items,total})=>{
        if (!active) return;
        setResults(items);count(total);
        setSelected(0);
      }).catch(() => {
        if (active) {
          setResults([]);
          setError(true);
        }
      }).finally(() => { if (active) setLoading(false); });
    }, 120);

    return () => { active = false; clearTimeout(timer); };
  }, [query, tag, field, dir, kind,sort,limit, index?.revision, index?.indexing, index?.root]);

  useEffect(() => { selectedItem.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);

  useEffect(()=>more(80),[field,dir,tag,query,kind,sort]);
  function updateQuery(value: string) {
    setLoading(true);
    setQuery(value);
  }

  return <div className="modal-layer">
    <section className="modal search-modal" role="dialog" aria-modal="true" aria-labelledby="search-title"
      onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
      <div className="search-heading">
        <h2 id="search-title">搜索笔记</h2>
        <button type="button" className="icon-button" aria-label="关闭搜索" onClick={close}><X size={17} /></button>
      </div>
      <div className="search-field">
        <Search size={17} />
        <input autoFocus maxLength={256} aria-label="搜索词" placeholder="搜索标题、路径或正文"
          value={query} onChange={(event) => updateQuery(event.target.value)} onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || loading || !results.length) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const offset = event.key === 'ArrowDown' ? 1 : -1;
              setSelected((position) => (position + offset + results.length) % results.length);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              void jump(results[selected]);
            }
          }} />
      </div>
      <div className="inline-fields">
        <select className="field" aria-label="搜索范围" value={field} onChange={e=>scope(e.target.value)}>
          {['全部','标题','正文','路径'].map(t=><option key={t}>{t}</option>)}</select>
        <input className="field" aria-label="限定目录" value={dir} placeholder="目录（含子目录）" onChange={e=>folder(e.target.value)}/>
        <input className="field" aria-label="必选标签" value={tag} placeholder="标签，以空格分隔" onChange={e=>setTag(e.target.value)}/>
      </div>
      <div className="dt-row"><select aria-label="文件类型" className="dt-input" value={kind} onChange={e=>type(e.target.value)}>{['笔记','白板','数据库','附件'].map(k=><option key={k}>{k}</option>)}</select>
      <select className="dt-input" aria-label="结果排序" value={sort} onChange={e=>order(e.target.value)}>{['相关性','目录','修改时间'].map(k=><option key={k}>{k}</option>)}</select>
      <button className="button" onClick={()=>toggle(!tools)}>历史与常用</button><button className="button" onClick={()=>{const name=promptName.current?.value.trim();if(name){remember([{...current,name},...saved.filter(f=>f.name!==name)]);toggle(true)}else{toggle(true);say('请先填写搜索名称')}}}>保存搜索</button></div>
      {kind!=='笔记'&&<small>此类型仅搜索文件名和路径，标签与正文过滤不生效。</small>}
      {tools&&<div className="query-options"><input className="dt-input" ref={promptName} placeholder="输入搜索名称再点保存"/>
       <label><input type="checkbox" checked={record} onChange={e=>recording(e.target.checked)}/>保留本库历史</label><button className="button" onClick={()=>keep([])}>清空历史</button>
       {[...saved,...history].map((f,i)=><div className="dt-row" key={i}><button className="dt-tab" onClick={()=>select(f)}>{f.name||f.query} · {f.kind}</button><button className="dt-tab" onClick={()=>f.name?remember(saved.filter(x=>x!==f)):keep(history.filter(x=>x!==f))}>移除</button></div>)}</div>}
      {warn&&<small>{warn}</small>}
      {tag && <button type="button" className="button tag-filter" aria-label={'清除标签 ' + tag}
        onClick={() => { setLoading(true); setTag(''); }}><Hash size={14} />{tag}<X size={14} /></button>}
      {loading || index?.indexing ? <p className="search-empty">正在检索笔记…</p> :
        error ? <p className="search-empty" role="alert">搜索失败，请重新输入或打开笔记库。</p> :
          !results.length ? <p className="search-empty">没有找到符合条件的笔记。</p> :
            <ul className="search-results">
              {results.map((result, position) => <li key={result.path}>
                <button ref={position === selected ? selectedItem : undefined} className={'search-result' + (position === selected ? ' current' : '')}
                  onClick={() => void jump(result)}>
                  <span className="search-result-title"><strong>{result.title}</strong><small>{result.path}</small><ArrowUpRight size={14} /></span>
                  {result.snippet && <span className="search-snippet">{result.line?'第 '+result.line+' 行　':''}{highlight(result.snippet,query)}</span>}
                </button>
              </li>)}
            </ul>}
      {!loading && !index?.indexing && <p className="search-status">共 {total} 条
        {total>limit&&<button className="button" onClick={()=>more(limit+80)}>加载更多</button>}</p>}
      {!!index?.skipped && <p className="search-status">有 {index.skipped} 篇笔记暂不可读取，未纳入搜索。</p>}
    </section>
  </div>;
}

export function LinkChoices({ options, close, open }: {
  options: NoteChoice[];
  close: () => void;
  open: (path: string) => void;
}) {
  return <div className="modal-layer">
    <section className="modal search-modal" role="dialog" aria-modal="true" aria-labelledby="link-title"
      onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
      <div className="search-heading">
        <h2 id="link-title">选择同名笔记</h2>
        <button type="button" autoFocus className="icon-button" aria-label="关闭候选列表" onClick={close}><X size={17} /></button>
      </div>
      <ul className="search-results">
        {options.map((option) => <li key={option.path}>
          <button className="search-result" onClick={() => open(option.path)}>
            <span className="search-result-title"><strong>{option.title}</strong><small>{option.path}</small><ArrowUpRight size={14} /></span>
          </button>
        </li>)}
      </ul>
    </section>
  </div>;
}
