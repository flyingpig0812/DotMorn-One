import {useEffect,useState} from 'react';
import {FolderOpen,Check,CloudDownload,CloudUpload,ShieldCheck} from 'lucide-react';
import {type Access,type Library,phone} from '../platform/mobile.ts';
import {rustNotices} from '../platform/profiles.ts';
import {platform} from '../platform/index.ts';
import type {DraftInfo} from '../shared/drafts.ts';
import {themeColors,type Theme} from '../shared/theme.ts';
import {MobileSync} from './MobileSync.tsx';
import type {Props} from './Pages.tsx';

type Options=Props&{theme:Theme;changeTheme:(theme:Theme)=>void;activate:(state:Library,message?:string)=>void};
export function Settings({root,refresh,error,open,theme,changeTheme,activate}:Options){
  const [access,update]=useState<Access>({name:'',granted:false}),[list,registry]=useState<Awaited<ReturnType<typeof phone.libraries>>>();
  const [licenses,setLicenses]=useState('');
  const [busy,lock]=useState(true),[message,report]=useState(''),[drafts,show]=useState<DraftInfo[]>([]);
  useEffect(()=>{
    let live=true;
    async function load(){
      const libraries=await phone.libraries();
      if(!live)return;
      registry(libraries);
      const current=await phone.access('inspect');
      if(!live)return;
      update(current);
      const {items}=await platform.history.listDrafts(root);
      if(live)show(items.filter(d=>d.state!=='same'));
    }
    load().catch(e=>{if(live)error(e)}).finally(()=>{if(live)lock(false)});
    return ()=>{live=false};
  },[root,error]);
  async function perform(fn:()=>Promise<void>){
    if(busy)return;
    lock(true);report('');
    try{await fn()}catch(e){error(e)}finally{lock(false)}
  }
  async function grant(op:'grant'|'forget'){
    update(await phone.access(op));
    report(op==='forget'?'已取消授权，导入的本机副本仍可使用。':'已授权，可选择导入或导出。');
  }
  return <>
    <h2>外观</h2>
    <div className="phone-themes">{(Object.keys(themeColors) as Theme[]).map(key=>
      <button key={key} aria-pressed={theme===key} onClick={()=>changeTheme(key)}><i style={{background:themeColors[key].panel}}/>{themeColors[key].name}</button>)}</div>
    {drafts.length>0&&<>
      <h2>未保存的草稿</h2>
      <div className="phone-card">{drafts.map(d=><button key={d.documentId} className="phone-note" disabled={busy}
        onClick={()=>void perform(async()=>{
          const saved=await platform.history.resolveDraft(root,d,'copy');
          if(saved.status!=='done')throw Error(saved.reason||'请检查草稿状态');
          const note=await platform.vault.read(saved.target);
          if(note)open({path:saved.target,note});
          refresh();
        })}><span><b>{d.path}</b><small>{new Date(d.updatedAt).toLocaleString()}</small></span>恢复副本</button>)}</div>
    </>}
    <h2>本机笔记库</h2>
    <div className="phone-card">
      {list?.libraries.map(item=><button key={item.id} className="phone-note" disabled={busy||item.id===list.current}
        onClick={()=>void perform(async()=>activate(await phone.activate(item.id)))}>
        <FolderOpen/><span><b>{item.id==='Local'?'我的笔记':'导入 · '+new Date(item.created).toLocaleString()}</b>
        <small>{item.id==='Local'?'应用专属目录':item.id.slice(0,8)}</small></span>{item.id===list.current&&<Check/>}
      </button>)}
    </div>
    <h2>系统文件夹</h2>
    <div className="phone-card phone-folder">
      <button disabled={busy} onClick={()=>void perform(()=>grant('grant'))}><ShieldCheck/>{access.granted?'更换授权目录':'选择并授权目录'}</button>
      {access.granted&&<>
        <p>已授权 · {access.name}</p>
        <div className="phone-pair">
          <button disabled={busy} onClick={()=>void perform(async()=>{
            const lib=await phone.import(root);
            activate(lib,'已导入 '+lib.files+' 个文件，跳过 '+lib.skipped+' 项。');
          })}><CloudDownload/>导入副本</button>
          <button disabled={busy} onClick={()=>void perform(async()=>{
            const r=await phone.export(root);
            report('已导出 '+r.files+' 个文件到 '+r.name+'，跳过 '+r.skipped+' 项。');
          })}><CloudUpload/>导出新目录</button>
        </div>
        <button disabled={busy} className="phone-clear" onClick={()=>void perform(()=>grant('forget'))}>取消目录授权</button>
      </>}
      {message&&<p role="status">{message}</p>}
      <small>导入会新建一个本机笔记库，不会写回原目录。卸载前请先导出或同步。仅传输笔记和常见附件，不含隐藏目录、配置和历史。</small>
      <small>最多 4,096 个文件和目录，16 层。笔记上限 4 MB，附件 24 MB，合计 256 MB。</small>
    </div>
    <MobileSync root={root} refresh={refresh}/>
    <h2>关于 DotMorn One</h2>
    <div className="phone-card">
      <button aria-expanded={!!licenses} disabled={busy} onClick={()=>void perform(async()=>{
        if(licenses){setLicenses('');return}
        const shared=await import('../../../../docs/licenses/THIRD-PARTY-NOTICES.txt?raw');
        setLicenses(shared.default+'\n'+await rustNotices());
      })}>{licenses?'收起第三方许可':'查看第三方许可'}</button>
      {!!licenses&&<pre className="phone-notices" tabIndex={0}>{licenses}</pre>}
    </div>
  </>;
}
