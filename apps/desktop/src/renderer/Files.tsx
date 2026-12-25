import { filterTreeAttachments } from '../shared/tree-attachments.ts';
import { useTreeAttachments } from './TreeAttachments.tsx';
import {FileIcon} from './attachment-ui.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type DragEvent } from 'react';
import { ChevronDown, ChevronRight, Ellipsis, FileText, Folder, Image, LayoutGrid, Paperclip, TableProperties } from 'lucide-react';
import type { Entry } from '../shared/contracts.ts';
import { readLocal, useLocal, writeLocal } from './local.ts';
import { TreeOptions, type BeginFile } from './TreeTools.tsx';
import { under, attachmentType, type MoveRequest } from '../shared/file-management.ts';
import type { FileAction } from './FileActions.tsx';

type Props = {
  entries: Entry[];
  active?: string;
  starMany?:(items:string[])=>void;
  open: (path: string) => void;
  action: FileAction | null;
  choose: (action: FileAction | null) => void;
  move: (request: MoveRequest) => void;
  busy: boolean;
  error: string;
  root: string;
  begin: BeginFile;
  creating?: { parent: string; node: ReactNode };
};

const type = 'application/x-mynode-file';
export function FileTree(props: Props) {
  const { root, entries, active, creating, move, busy }=props;
  const {filter: attachmentFilter} = useTreeAttachments(root);
  const activeTypes = attachmentFilter.enabled ? attachmentFilter.types.join(',') : '';
  const filtered = useMemo(() => filterTreeAttachments(entries, attachmentFilter), [entries, activeTypes]);
  const [folds, setFolds]=useLocal<string[]>('tree-fold:'+root,[]);
  const [sort]=useLocal('sort:'+root,0);
  const [dates,setDates]=useState<Record<string,[number,number]>>({});
  const [point,setPoint]=useState<{x:number;y:number}>();
  const [over, mark]=useState<string|null>(null);
  const drag=useRef('');
  const oldActive=useRef(active);
  const folded=useMemo(()=>new Set(folds),[folds]);
  useEffect(()=>{
    if (sort<2) return;
    let alive=true;
    window.desktop.fileDates(root).then(v=>{if(alive)setDates(v);}).catch(()=>{});
    return ()=>{alive=false;};
  },[entries,root,sort]);
  function reveal(path?:string) {
    if (path) {
      const key='tree-fold:'+root;
      writeLocal(key,readLocal<string[]>(key,[]).filter(f=>!under(path,f)));
    }
    requestAnimationFrame(()=>document.querySelector('.file-row.selected')?.scrollIntoView({block:'nearest'}));
  }
  useLayoutEffect(()=>{
    const locate=(e?:Event)=>{
      const path=(e as CustomEvent|undefined)?.detail;
      if(typeof path==='string'){
        filter('');reveal(path);requestAnimationFrame(()=>{const row=document.querySelector<HTMLElement>('[data-item="'+CSS.escape(path)+'"]');row?.scrollIntoView({block:'nearest'});row?.focus()});
      }else reveal(active);
    };
    if (oldActive.current!==active && readLocal('locate:'+root,true)) locate();
    if (active) oldActive.current=active;
    window.addEventListener('reveal-note',locate);
    return ()=>window.removeEventListener('reveal-note',locate);
  },[root,active]);
  useLayoutEffect(()=>{ if (creating?.parent) reveal(creating.parent); },[creating?.parent]);
  useEffect(()=>{
    if (!over || !folded.has(over)) return;
    const timer=setTimeout(()=>setFolds(folds.filter(p=>p!==over)),500);
    return ()=>clearTimeout(timer);
  },[over,JSON.stringify(folds)]);
  function drop(e:DragEvent,folder:string,commit=false) {
    if (!e.dataTransfer.types.includes(type)) return;
    e.preventDefault(); e.stopPropagation();
    const from=drag.current;
    if (!from || busy || under(folder,from) || from.split('/').slice(0,-1).join('/')===folder) {
      e.dataTransfer.dropEffect='none'; mark(null); return;
    }
    e.dataTransfer.dropEffect='move';
    if (!commit) {mark(folder);return;}
    mark(null);drag.current='';
    move({from,folder,name:from.split('/').at(-1)!});
  }
  const sorted=useMemo(()=>{
    const order=(items:Entry[]):Entry[]=>items.map(i=>i.children?{...i,children:order(i.children)}:i)
      .sort((a,b)=>{
        if (!!a.children!==!!b.children) return a.children?-1:1;
        const byName=a.name.localeCompare(b.name,'zh-CN',{numeric:true})||a.path.localeCompare(b.path);
        if (sort<2) return sort?-byName:byName;
        const idx=sort<4?0:1;
        return ((dates[a.path]?.[idx]??0)-(dates[b.path]?.[idx]??0))*(sort%2?1:-1)||byName;
      });
    return sort?order(filtered):filtered;
  },[sort,dates,filtered]);
  const [q,filter]=useState(''),[multi,pick]=useState<string[]>([]),[dest,preview]=useState<string|null>(null);
  function search(list:Entry[]):Entry[]{return list.flatMap(f=>{
    const children=f.children&&search(f.children);
    return f.name.toLowerCase().includes(q.trim().toLowerCase())?[f]:children?.length?[{...f,children}]:[]
  })}
  const tree=useMemo(()=>q?search(sorted):sorted,[q,sorted]);
  function flatten(list:Entry[],all=false):Entry[]{return list.flatMap(f=>[f,...f.children&&(q||all||!folded.has(f.path))?flatten(f.children,all):[]])}
  const flat=useMemo(()=>flatten(tree),[tree,folded,q]),all=useMemo(()=>flatten(entries,true),[entries]);
  const picked=multi.filter(p=>all.some(f=>f.path===p)&&!multi.some(b=>b!==p&&under(p,b)));
  const anchor=useRef('');
  useLayoutEffect(() => {
    // Hidden files must not remain selected or reappear in a later batch operation.
    if (!multi.length && !anchor.current) return;
    const visiblePaths = new Set(flat.map(entry => entry.path));
    const remaining = multi.filter(path => visiblePaths.has(path));
    if (remaining.length !== multi.length) {
      pick(remaining);
      preview(null);
    }
    if (!visiblePaths.has(anchor.current)) anchor.current = '';
  }, [activeTypes]);
  function choose(p:string,ctrl:boolean,shift:boolean){
    preview(null);
    const i=flat.findIndex(f=>f.path===anchor.current),j=flat.findIndex(f=>f.path===p);
    if(shift&&i>=0){pick(flat.slice(Math.min(i,j),Math.max(i,j)+1).map(f=>f.path));return true}
    anchor.current=p;
    if(ctrl){pick(multi.includes(p)?multi.filter(f=>f!==p):[...multi,p]);return true}
    pick([]);return false;
  }
  const state={multi,choose,folded:q?new Set<string>():folded,over,drop,drag,toggle:(p:string)=>{if(folded.has(p))void window.desktop.prioritize(p);setFolds(folded.has(p)?folds.filter(i=>i!==p):[...folds,p])}};
  return <div className={'file-scroll'+(over===''?' file-drop-root':'')} onContextMenu={e=>{
    if (e.defaultPrevented || (e.target as Element).closest('input,select')) return;
    e.preventDefault();setPoint({x:e.clientX,y:e.clientY});
  }} onDragOver={e=>drop(e,'')} onDrop={e=>drop(e,'',true)} onDragEnd={()=>{mark(null);drag.current='';}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))mark(null);}}>
    <div className="tree-filter"><input className="dt-input" type="search" value={q} placeholder="筛选文件…" aria-label="筛选文件" onChange={e=>{filter(e.target.value);if(!e.target.value)reveal(active)}} onKeyDown={e=>{if(e.key==='Escape'){filter('');pick([]);reveal(active)}}}/></div>
    {!!picked.length&&<div className="tree-batch"><b>已选 {picked.length} 项</b>
      <button onClick={()=>void window.desktop.copyCode(picked.join('\n'))}>复制路径</button>
      <button onClick={()=>props.starMany?.(picked.filter(p=>/\.(md|canvas|base)$/i.test(p)))}>收藏文档</button>
      <button onClick={()=>preview('')}>移动预览</button><button onClick={()=>pick([])}>取消</button>
      {dest!==null&&<><select className="dt-input" value={dest} onChange={e=>preview(e.target.value)}><option value="">根目录</option>{all.filter(e=>e.children).map(e=><option key={e.path}>{e.path}</option>)}</select>
      {picked.map(p=>{const name=p.split('/').at(-1)!,target=(dest?dest+'/':'')+name;
        return <p key={p}>{p} → {target}　{under(dest,p)?'不能移入自身':all.some(f=>f.path.toLowerCase()===target.toLowerCase())||picked.filter(f=>f.split('/').at(-1)!.toLowerCase()===name.toLowerCase()).length>1?'目标重名':'可移动'}</p>})}<small>仅作预览，文件保持原位</small></>}
    </div>}
    {!creating?.parent && creating?.node}
    {!filtered.length && !creating && <p className="side-empty">{entries.length ? '当前没有可见的笔记，可通过回形针显示附件。' : '这里还没有笔记或白板。'}</p>}
    {point && <TreeOptions root={root} entries={entries} begin={props.begin} point={point} close={()=>setPoint(undefined)}/>}
    <Rows {...props} entries={tree} depth={0} state={state}/>
    {over!==null && <div className="drop-root-label">移动到笔记库根目录</div>}
  </div>;
}

type RowsProps=Props & { depth:number; state:{multi:string[];choose:(p:string,ctrl:boolean,shift:boolean)=>boolean;
  folded:Set<string>; over:string|null; drop:(e:DragEvent,folder:string,commit?:boolean)=>void;
  drag:{current:string};toggle:(path:string)=>void;
} };
function Slice({options,first}:{options:RowsProps;first:boolean}) {
  const node=useRef<HTMLLIElement>(null);
  const [visible,set]=useState(first);
  const [focused,retain]=useState(false);
  const {entries,active,action}=options;
  function rows(items:Entry[]):number{
    return items.reduce((sum,e)=>sum+1+(e.children&&!options.state.folded.has(e.path)?rows(e.children):0),0);
  }
  const selected=entries.some(e=>e.path===active || (e.children&&(active?.startsWith(e.path+'/')||options.creating?.parent===e.path||options.creating?.parent.startsWith(e.path+'/'))) || (action&&'entry' in action&&action.entry.path===e.path));
  useLayoutEffect(()=>{
    const el=node.current!;
    const observer=new IntersectionObserver(([entry])=>set(entry.isIntersecting),{
      root:el.closest('.file-scroll'),rootMargin:'420px 0px'
    });
    observer.observe(el);return ()=>observer.disconnect()
  },[]);
  return <li ref={node} onFocusCapture={()=>retain(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))retain(false)}} style={{minHeight:'calc('+rows(entries)+' * var(--row-height,34px))'}}>{(visible||selected||focused)&&<Rows {...options}/>}</li>
}

function Rows({entries,depth,state,...props}:RowsProps) {
  const { active, open, action, choose, move, busy, error } = props;
  const restoreRow = useRef<HTMLLIElement | null>(null);
  useLayoutEffect(() => {
    // 取消改名后在同一轮渲染恢复焦点，避免稍后抢走新打开的菜单焦点。
    restoreRow.current?.querySelector<HTMLButtonElement>('.file-row')?.focus({ preventScroll: true });
    restoreRow.current = null;
  }, [action]);
  if(entries.length>300){
    return <ul className="files">{Array.from({length:Math.ceil(entries.length/60)},(_,i)=>
      <Slice key={i} first={i===0} options={{...props,entries:entries.slice(i*60,i*60+60),depth,state}}/>)}</ul>
  }
  return <ul className="files">
    {entries.map((entry) => {
      const attachment = attachmentType(entry.path);
      const Icon = entry.children ? Folder : /\.canvas$/i.test(entry.path) ? LayoutGrid
        : /\.base$/iu.test(entry.path) ? TableProperties : attachment === 'image' ? Image : attachment ? Paperclip : FileText;
      const expanded = !!entry.children && !state.folded.has(entry.path);
      const editing = action?.kind === 'rename' && action.entry.path === entry.path;
      const menuOpen = action?.kind === 'menu' && action.entry.path === entry.path;
      const leaf = editing ? entry.path.split('/').at(-1)! : '';
      const paddingLeft = (entry.children ? 10 : 23) + depth * 16;

      function showMenu(trigger: HTMLElement, point?: { clientX: number; clientY: number }, confirmDelete = false) {
        const rect = trigger.getBoundingClientRect();
        const mouse = point && (point.clientX || point.clientY);
        choose({ kind: 'menu', entry, trigger, confirmDelete,
          x: mouse ? point.clientX : rect.right, y: mouse ? point.clientY : rect.top });
      }

      return <li key={entry.path}>
        {editing ? <div className="file-rename">
          <div className="file-rename-row" style={{ paddingLeft }}>
            <Icon size={15} />
            <input aria-label="重命名" autoFocus defaultValue={leaf} readOnly={busy} maxLength={120}
              onFocus={({ currentTarget }) => {
                const dot = leaf.lastIndexOf('.');
                currentTarget.setSelectionRange(0, !entry.children && dot > 0 ? dot : leaf.length);
              }}
              onBlur={() => { if (!busy) choose(null); }}
              onChange={() => { if (error) choose(action); }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || busy || !['Escape', 'Enter'].includes(event.key)) return;
                event.preventDefault();
                const name = event.currentTarget.value.trim();
                if (event.key === 'Enter' && name && name !== leaf) {
                  move({ from: entry.path, folder: entry.path.split('/').slice(0, -1).join('/'), name });
                } else {
                  restoreRow.current = event.currentTarget.closest('li');
                  choose(null);
                }
              }} />
          </div>
          {error && <p role="alert">{error}</p>}
        </div> : <div className={'file-entry' + (menuOpen ? ' menu-open' : '')}
          onContextMenu={(event) => {
            event.preventDefault();
            showMenu((event.target as Element).closest('button') ?? event.currentTarget, event);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              event.preventDefault();
              showMenu(event.target as HTMLElement);
            } else if (!event.shiftKey && (event.key === 'F2' || event.key === 'Delete')) {
              event.preventDefault();
              if (event.key === 'F2') choose({ kind: 'rename', entry });
              else showMenu(event.target as HTMLElement, undefined, true);
            }
          }}>
          <button type="button" data-item={entry.path} className={'file-row' + (state.multi.includes(entry.path)?' batch-picked':'') + (entry.children ? ' folder-row' : '') + (entry.path === active ? ' selected' : '')}
            aria-expanded={entry.children ? expanded : undefined} aria-current={entry.path === active ? 'page' : undefined}
            title={entry.path} style={{ paddingLeft }}
            draggable={!busy} data-drop={state.over===entry.path || undefined}
            onDragStart={e=>{state.drag.current=entry.path;e.dataTransfer.setData(type,entry.path);e.dataTransfer.effectAllowed='move';}}
            onDragOver={e=>state.drop(e,entry.children?entry.path:entry.path.split('/').slice(0,-1).join('/'))}
            onDrop={e=>state.drop(e,entry.children?entry.path:entry.path.split('/').slice(0,-1).join('/'),true)}
            onClick={e=>{if(!state.choose(entry.path,e.ctrlKey||e.metaKey,e.shiftKey))entry.children?state.toggle(entry.path):open(entry.path)}}>
            {entry.children && (expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
            {attachment&&!entry.children?<FileIcon path={entry.path}/>:<Icon size={15} />}<span>{entry.name}</span>
          </button>
          <button type="button" className="icon-button file-entry-menu" aria-label={'文件操作：' + entry.path}
            aria-haspopup="menu" aria-expanded={menuOpen} title="文件操作"
            onClick={(event) => showMenu(event.currentTarget)}><Ellipsis size={15} /></button>
        </div>}
        {expanded && props.creating?.parent===entry.path && props.creating.node}
        {expanded && <Rows {...props} state={state} entries={entry.children!} depth={depth + 1} />}
      </li>;
    })}
  </ul>;
}
