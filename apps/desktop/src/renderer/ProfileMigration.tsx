import {useEffect,useState} from 'react';
import {ArrowLeftRight,Check,FolderSearch,RotateCcw} from 'lucide-react';
import {nativeDesktop,profileRequest,type Preview,type ProfileStatus} from '../platform/profiles.ts';
import './profile-migration.css';

export function ProfileMigration(){
  const [info,setInfo]=useState<ProfileStatus>();
  const [preview,show]=useState<Preview>();
  const [source,choose]=useState('');
  const [busy,setBusy]=useState(false);
  const [agreed,agree]=useState(false);
  const [message,say]=useState('');
  const [back,rollback]=useState(false);
  const fail=(e:unknown)=>say(e instanceof Error?e.message:'无法检测旧配置');
  useEffect(()=>{
    if(!nativeDesktop())return;
    let current=true;
    void profileRequest('status').then(data=>{
      if(current){setInfo(data);choose(data.brands[0]??'')}
    }).catch(fail);
    return ()=>{current=false};
  },[]);
  if(!nativeDesktop())return null;
  function clear(){show(undefined);agree(false);say('');rollback(false)}
  async function act(op:'preview'|'copy'|'rollback'|'cancel'){
    if(busy)return;
    setBusy(true);say('');
    try{
      if(op==='preview'){
        clear();show(await profileRequest<Preview>('preview',{source}));
      }else{
        setInfo(await profileRequest(op,{source,token:preview?.token,confirmed:op==='cancel'||agreed}));
        clear();
      }
    }catch(e){clear();fail(e)}
    finally{setBusy(false)}
  }
  return <section className="dm-migration" aria-label="旧版数据迁移">
    <h3><ArrowLeftRight size={16}/>旧版数据迁移</h3>
    {info?.warning?<p role="alert">配置选择记录损坏，本次已使用默认配置。副本保留在应用数据目录。</p>:<>
      <p>当前使用{info?.source?'来自 '+info.source+' 的独立副本':'默认配置'}。迁移只复制设置、布局、草稿、本地历史和统计，笔记仍在原目录。</p>
      {info?.pending?<div className="dm-migration-actions">
        <strong role="status">已准备好配置切换。请完全退出应用并重新打开。</strong>
        <button type="button" className="button" disabled={busy} onClick={()=>void act('cancel')}>撤销待生效切换</button>
      </div>:<>
        {!!info?.brands.length?<div className="dm-migration-actions">
          <select aria-label="旧版配置来源" disabled={busy} value={source} onChange={e=>{clear();choose(e.target.value)}}>
            {info.brands.map(name=><option key={name}>{name}</option>)}
          </select>
          <button type="button" className="button" disabled={busy} onClick={()=>void act('preview')}><FolderSearch size={15}/>预览迁移</button>
          {info.rollback&&<button type="button" className="button" disabled={busy} onClick={()=>{clear();rollback(true)}}><RotateCcw size={15}/>切回上一份配置</button>}
        </div>:info?.rollback?<button type="button" className="button" onClick={()=>{clear();rollback(true)}}>切回上一份配置</button>:info&&<p>未检测到 MyNode、DotTask 或 DotMorn One 旧版本地配置。</p>}
        {preview&&<div className="dm-migration-plan">
          <strong>{preview.source} · {preview.count} 个文件 · {preview.bytes<1048576?Math.ceil(preview.bytes/1024)+' KB':(preview.bytes/1048576).toFixed(1)+' MB'}</strong>
          <p>{Object.entries(preview.groups).map(([name,n])=>name+' '+n).join('　')}</p>
          {preview.last&&<p>将重新打开的笔记库　{preview.last}</p>}
          {!!preview.skipped&&<p>另有 {preview.skipped} 个未识别或无需复制的文件保留在原处。</p>}
          <p>不会导入登录凭据、MCP 授权、浏览器缓存和下载包。外部自动备份需重新选择目录。界面快捷键等偏好可用下方 JSON 另行导入。</p>
        </div>}
        {(preview||back)&&<div className="dm-migration-plan">
          <p>{back?'切回后仍保留这份配置。':'旧配置和当前配置均会保留。'}切换配置不会撤销已经写入笔记的内容。</p>
          <label><input type="checkbox" checked={agreed} disabled={busy} onChange={e=>agree(e.target.checked)}/>我已关闭旧版应用，并备份笔记</label>
          <div className="dm-migration-actions">
            <button type="button" className="button primary" disabled={busy||!agreed} onClick={()=>void act(back?'rollback':'copy')}><Check size={15}/>{back?'确认切回':'创建迁移副本'}</button>
            <button type="button" className="button" disabled={busy} onClick={clear}>取消</button>
          </div>
        </div>}
      </>}
    </>}
    {busy&&<p role="status">正在逐项核对配置，请稍候…</p>}
    {message&&<p role="alert">{message}</p>}
  </section>
}
