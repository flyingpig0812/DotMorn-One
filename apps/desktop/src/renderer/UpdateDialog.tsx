import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import ReactMarkdown from 'react-markdown';
import {createPortal} from 'react-dom';
import {ArrowDownToLine,Check,ChevronDown,X} from 'lucide-react';
import {repo,type Command,type Preferences,type Status} from '../shared/update.ts';
import './update.css';

let snapshot:Status|undefined;
const listeners=new Set<()=>void>();
const publish=(state:Status)=>{
 snapshot=state;
 document.documentElement.classList.toggle('dt-update-dot',['ready','deferred','available'].includes(state.stage)&&state.ignored!==state.release?.version&&state.remind<=Date.now());
 listeners.forEach(fn=>fn());
};
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}};
function useUpdate(){return useSyncExternalStore(subscribe,()=>snapshot)}
async function action(cmd:Command,prefs?:Partial<Preferences>){
 try{await window.desktop.updateCommand(cmd,prefs)}
 catch(e){if(snapshot)publish({...snapshot,message:String(e).split('Error: ').at(-1)||'操作失败'})}
}
const size=(bytes:number)=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.round(bytes/1024)+' KB';
const time=(n:number)=>n?new Date(n).toLocaleString('zh-CN'):'尚未检查';
function Notes({text}:{text:string}){
 return <div className="du-notes"><ReactMarkdown skipHtml components={{img:()=>null,a:({children})=><span>{children}</span>}}>{text}</ReactMarkdown></div>;
}
export function Choice({title,value,options,change,disabled}:{title:string;value:string;options:Record<string,string>;change:(v:string)=>void;disabled?:boolean}){
 const [open,toggle]=useState(false),ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
   if(!open)return;
   const close=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))toggle(false)};
   document.addEventListener('pointerdown',close,true);return()=>document.removeEventListener('pointerdown',close,true);
 },[open]);
 return <div className="dt-choice" ref={ref} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))toggle(false)}} onKeyDown={e=>{
    if(e.key==='Escape'&&open){e.stopPropagation();toggle(false);ref.current?.querySelector('button')?.focus()}
    if(['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();toggle(true);
      requestAnimationFrame(()=>{const items=Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role=option]')??[]);
      const i=items.indexOf(document.activeElement as HTMLButtonElement);
      items[(i<0?0:i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()});
    }
 }}>
 <button type="button" disabled={disabled} className="button" aria-label={title} aria-haspopup="listbox" aria-expanded={open} onClick={()=>toggle(!open)}>{options[value]}<ChevronDown size={15}/></button>
 {open&&<div role="listbox" aria-label={title}>{Object.entries(options).map(([k,label])=><button type="button" role="option" key={k} aria-selected={k===value} onClick={()=>{toggle(false);change(k);ref.current?.querySelector('button')?.focus()}}>{label}{value===k&&<Check size={15}/>}</button>)}</div>}</div>;
}
export function UpdateProgress({compact=false,network}:{compact?:boolean;network?:()=>void}){
 const s=useUpdate();if(!s)return null;
 const {release:r,stage,bytes,speed,prefs:p}=s;
 const ready=['ready','deferred'].includes(stage),running=['checking','downloading','verifying','preparing','installing'].includes(stage);
 const btn=(label:string,cmd:Command)=><button className="button" type="button" onClick={()=>void action(cmd)}>{label}</button>;
 const set=(patch:Partial<Preferences>)=>void action('configure',patch);
 const percent=r?Math.floor(100*bytes/r.asset.size):0;
 return <section className="dt-updates">
 <h3>软件更新</h3>
 <div className="du-line"><strong role="status">{s.message}</strong>
 {stage==='failed'&&network&&<button className="button" onClick={network}>网络设置</button>}
 {!running&&stage!=='ready'&&btn('检查更新','check')}{ready&&btn('立即安装','show')}{stage==='checking'&&btn('取消','cancel')}</div>
 {!compact&&<small>当前 v{s.current} · {({setup:'安装版',portable:'便携版',zip:'ZIP 解压版',dev:'开发环境',unknown:'未知安装类型'})[s.kind]} · 上次检查 {time(s.checked)}</small>}
 {r&&<>
 <p>新版本 v{r.version} · {size(r.asset.size)} · {r.date.slice(0,10)}</p>
 {!compact&&<details><summary>查看更新内容</summary><Notes text={r.notes}/></details>}
 {['downloading','paused','verifying'].includes(stage)&&<><progress value={bytes} max={r.asset.size}/><small>{percent}% · {size(bytes)} / {size(r.asset.size)} {speed>0&&' · '+size(speed)+'/s · 剩余约 '+Math.ceil((r.asset.size-bytes)/speed)+' 秒'}</small></>}
 <div className="du-actions">
 {stage==='downloading'&&btn('暂停','pause')}{stage==='paused'&&btn('继续下载','download')}
 {['paused','downloading'].includes(stage)&&btn('取消下载','cancel')}
 {['available','failed'].includes(stage)&&<>{btn(stage==='failed'?'重新下载':'下载更新','download')}{btn(s.ignored===r.version?'取消忽略':'忽略此版本','ignore')}{btn('稍后提醒','later')}</>}
 </div></>}
 {!compact&&<>
 <h3>更新设置</h3>
 <div className="du-line">更新方式<Choice title="更新方式" value={p.mode} options={{manual:'手动更新',automatic:'自动更新'}} change={v=>set({mode:v as Preferences['mode']})}/></div>
 <small>{p.mode==='manual'?'仅在你点击检查更新时访问 GitHub。':'自动检查并在后台下载，安装前始终需要你确认。'}</small>
 {p.mode==='automatic'&&<div className="du-line">检查频率<Choice title="检查频率" value={p.frequency} options={{launch:'每次启动',daily:'每天',weekly:'每周'}} change={v=>set({frequency:v as Preferences['frequency']})}/></div>}
 <div className="du-line">更新通道<Choice title="更新通道" disabled={running} value={p.channel} options={{stable:'正式版',preview:'预发布版'}} change={v=>set({channel:v as Preferences['channel']})}/></div>
 {(['backup','restart'] as const).map((key,i)=>{
 const title=i?'更新后重新启动':'更新前备份配置';
 return <div key={key} className="du-line">{title}<button type="button" role="switch" aria-label={title} aria-checked={p[key]} className="du-switch" onClick={()=>set({[key]:!p[key]})}><i/></button></div>})}
 <details><summary>更新历史</summary>{!s.history.length&&<p>暂无更新记录</p>}{s.history.map((row,i)=><p key={i}>v{row.from} → v{row.to} · {row.error||'更新成功'} · {time(row.time)} · {row.mode==='automatic'?'自动':'手动'} <small>检查 {time(row.checked)} · 下载 {row.downloaded?time(row.downloaded):'未完成'}</small> <button className="button" onClick={()=>void window.desktop.openLink(repo+'/releases/tag/v'+encodeURIComponent(row.to))}>版本说明</button></p>)}</details>
 <div className="du-actions">{[['GitHub 仓库',''],['官方下载','/releases'],['问题反馈','/issues']].map(([label,path])=><button className="button" key={label} onClick={()=>void window.desktop.openLink(repo+path)}>{label}</button>)}</div>
 </>}
 </section>;
}
export function UpdateBar(){
 const s=useUpdate();
 if(!s||['idle','latest','completed'].includes(s.stage)||s.release&&(s.release.version===s.ignored||s.remind>Date.now())&&s.stage==='available')return null;
 return <button className="job-trigger" onClick={()=>window.dispatchEvent(new Event('update-center'))}><ArrowDownToLine size={14}/>{s.stage==='downloading'&&s.release?'下载更新 '+Math.floor(s.bytes*100/s.release.asset.size)+'%':s.stage==='failed'?'更新失败':s.message}</button>;
}
export function UpdateDialog({busy,install,network}:{network:()=>void;busy:boolean;install:()=>Promise<void>}){
 const s=useUpdate(),[center,show]=useState(false),[error,fail]=useState('');
 const ref=useRef<HTMLDialogElement>(null);
 const prompt=s?.stage==='ready'&&!!s.prompt,success=s?.stage==='completed'&&!!s.prompt;
 useEffect(()=>{
   const off=window.desktop.onUpdate(publish);
   void window.desktop.updateCommand('status').then(state=>{if(!snapshot||snapshot.stage===state.stage)publish(state)}).catch(()=>{});
   const on=()=>show(true);window.addEventListener('update-center',on);
   return()=>{off();window.removeEventListener('update-center',on)};
 },[]);
 const visible=center||prompt||success;
 useEffect(()=>{
   const dialog=ref.current;if(!dialog||!visible)return;
   if(!dialog.open)dialog.showModal();
   dialog.querySelector<HTMLButtonElement>('[data-safe]')?.focus();
   return()=>dialog.close();
 },[visible,prompt,success]);
 if(!s||!visible)return null;
 function dismiss(){if(busy&&prompt)return;show(false);fail('');if(prompt||success)void action(success?'ack':'later')}
 const r=s.release;
 return createPortal(<dialog className="du-dialog" aria-label={prompt?'安装更新':'软件更新'} ref={ref} onCancel={e=>{e.preventDefault();dismiss()}} onKeyDown={e=>e.stopPropagation()}>
 <button disabled={busy&&prompt} aria-label="关闭更新窗口" className="icon-button du-close" onClick={dismiss}><X size={18}/></button>
 {prompt&&r?<><h2>新版本已准备就绪</h2><p>DotMorn One v{s.current} → v{r.version} · 已通过校验</p>
 <details><summary>查看完整更新内容</summary><Notes text={r.notes}/></details>
 <p>安装需要关闭 DotMorn One。{s.prefs.restart?'完成后将自动重新启动。':''}是否立即安装？</p>
 {s.kind==='zip'&&<p>新版将解压到相邻的新目录，原目录保留。</p>}
 {error&&<p role="alert">{error}</p>}
 <div className="du-actions"><button data-safe className="button" disabled={busy} onClick={dismiss}>稍后安装</button>
 <button className="button primary" disabled={busy} onClick={()=>{fail('');void install().catch(e=>fail(e.message))}}>立即安装</button></div></>:success?<><h2>更新已完成</h2><p>{s.message}</p><div className="du-actions"><button className="button" onClick={()=>void window.desktop.openLink(repo+'/releases/tag/v'+s.current)}>查看更新内容</button><button data-safe className="button" onClick={dismiss}>开始使用</button></div></>:<UpdateProgress compact network={()=>{dismiss();network()}}/>}
 </dialog>,document.body);
}
