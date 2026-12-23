import {useEffect,useState} from 'react';
import {attachmentType} from '../shared/file-management.ts';
import type {Entry,NoteChoice} from '../shared/contracts.ts';
import {expandTemplate,wikiResolver} from '../shared/knowledge.ts';
import {fileReferences} from '../shared/markdown-knowledge.ts';
import {useLocal} from './local.ts';
import {Popup} from './Popup.tsx';

export function Recent({choose,dismiss,x,y}:{choose:(root?:string)=>void;dismiss:()=>void;x:number;y:number}){
  const [list,show]=useState<string[]>([]);
  useEffect(()=>{void window.desktop.recentVaults().then(show)},[]);
  return <Popup title="最近笔记库" x={x} y={y-340} dismiss={dismiss}>
    <button role="menuitem" onClick={()=>choose()}>打开本地文件夹</button>
    <hr/>{list.map(root=><div key={root} className="recent-row"><button role="menuitem" title={root} onClick={()=>choose(root)}>
      {root.split(/[\\/]/).pop()}</button>
      <button title="从列表移除" onClick={e=>{e.stopPropagation();void window.desktop.recentVaults(root).then(show)}}>×</button>
    </div>)}
  </Popup>
}

export function Outgoing({path,text,notes,entries,open,choose,repair,jump}:{
  jump:(from:number,to:number)=>void;
  path:string;text:string;notes:NoteChoice[];entries:Entry[];open:(p:string)=>void;choose:(n:NoteChoice[])=>void;repair:()=>void
}){
  const extra:NoteChoice[]=[];
  const collect=(list:Entry[])=>list.forEach(e=>{if(e.children)collect(e.children);else if(!/\.md$/i.test(e.path))extra.push({title:e.name,path:e.path})});
  collect(entries);
  const resolve=wikiResolver([...notes,...extra]);
  const links=fileReferences(text).filter(l=>!/^([a-z]+:|#)/i.test(l.target)).sort((a,b)=>a.from-b.from);
  const grouped=new Map<string,{label:string;matches:NoteChoice[];refs:typeof links}>();
  const byPath=new Map<string,NoteChoice[]>();
  for(const note of [...notes,...extra]){
    const key=note.path.toLocaleLowerCase();
    const items=byPath.get(key)??[];items.push(note);byPath.set(key,items);
  }
  for(const l of links){
    let target=l.target.split('#')[0],matches:NoteChoice[]=[];
    if(l.kind==='wiki')matches=resolve(target);
    else try{
      // 逐段规范化相对路径，越出笔记库、无效编码和歧义目标不能合并。
      const parts=path.split('/').slice(0,-1);
      const relative=decodeURIComponent(target.split('?')[0]);
      if(relative.startsWith('/')||relative.includes('\\'))throw Error();
      for(const part of relative.split('/')){
        if(part==='..'){if(!parts.length)throw Error();parts.pop()}
        else if(part&&part!=='.')parts.push(part);
      }
      target=parts.join('/');
      matches=byPath.get(target.toLocaleLowerCase())??[];
    }catch{}
    const key=matches.length===1?'path:'+matches[0].path:'ref:'+l.from;
    const group=grouped.get(key)??{label:target,matches,refs:[]};
    group.refs.push(l);grouped.set(key,group);
  }
  return <div className="outgoing">
    {[...grouped].map(([key,{label,matches,refs}])=>{
      const lines=new Map<number,number>();
      return <section className="outgoing-group" key={key}>
        <button className="knowledge-row" title={matches.map(m=>m.path).join('\n')||label}
          onClick={()=>matches.length===1?(attachmentType(matches[0].path)?
            void window.desktop.openAttachment('root.md',matches[0].path.split('/').map(encodeURIComponent).join('/')).catch(()=>{}):open(matches[0].path)):matches.length?choose(matches):repair()}>
          <span>{label}</span><small>{matches.length===1?'打开':matches.length?'同名 · 选择':'缺失 · 检查'}</small>
        </button>
        <details><summary>{refs.length} 处引用</summary>{refs.map(l=>{
          const nth=(lines.get(l.line)??0)+1;
          lines.set(l.line,nth);
          return <button className="knowledge-row" key={l.from} onClick={()=>jump(l.from,l.to)}>第 {l.line} 行 · 第 {nth} 处</button>;
        })}</details>
      </section>
    })}
    {!links.length&&<p className="side-empty">当前笔记没有库内链接。</p>}
    <button className="button" onClick={repair}>检查并修复断链</button>
  </div>
}

export function Templates({root,list,title,close,open,create,insert}:{
  root:string;list:NoteChoice[];title?:string;close:()=>void;open:(path:string)=>void;create:()=>void;insert:(text:string)=>void
}){
  const [picked,pick]=useState(list[0]?.path??''),[body,preview]=useState('');
  const [normal,setNormal]=useLocal('template:new:'+root,''),[daily,setDaily]=useLocal('template:daily:'+root,'');
  useEffect(()=>{
    let active=true;preview('');
    if(picked)void window.desktop.read(picked).then(n=>{if(active)preview(n?.text??'')}).catch(()=>{});
    return ()=>{active=false}
  },[picked]);
  const select=(label:string,value:string,change:(s:string)=>void)=><label>{label}
    <select aria-label={label} value={value} onChange={e=>change(e.target.value)}>
      <option value="">空白</option>{list.map(v=><option key={v.path} value={v.path}>{v.path.slice(10)}</option>)}
      {value&&!list.some(v=>v.path===value)&&<option value={value}>模板已失效，请重新选择</option>}
    </select></label>;
  const expanded=expandTemplate(body,title||'示例标题');
  return <div className="modal-layer"><section className="modal prefs" role="dialog" aria-label="模板管理" aria-modal="true"
    onKeyDown={e=>{if(e.key==='Escape')close()}}>
    <header><strong>模板管理</strong><small>Templates/</small></header>
    {select('新建笔记默认模板',normal,setNormal)}{select('日记默认模板',daily,setDaily)}
    {select('预览模板',picked,pick)}
    <pre className="template-preview">{expanded||'模板支持 {{title}} 和 {{date}}'}</pre>
    <div className="modal-actions">
      <button className="button" onClick={create}>新建模板</button>
      <button className="button" disabled={!picked} onClick={()=>open(picked)}>编辑模板</button>
      <button className="button" onClick={close}>关闭</button>
      <button className="button primary" disabled={!body||!title} onClick={()=>insert(expanded)}>插入光标处</button>
    </div>
  </section></div>
}
