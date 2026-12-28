import {useEffect,useState} from 'react';
import {platform} from '../platform/index.ts';
import {actions,defaults,type SyncConfig,type SyncReply,type SyncRequest,type Plan} from '../shared/sync.ts';

export function MobileSync({root,refresh}:{root:string;refresh:()=>void}){
  const [config,setConfig]=useState<SyncConfig>(defaults),[password,secret]=useState('');
  const [ready,init]=useState(false),[busy,lock]=useState(false),[dirty,edit]=useState(false);
  const [info,report]=useState<SyncReply>(),[plan,preview]=useState<Plan>();
  const [approve,allow]=useState(false),[msg,warn]=useState(''),[limit,more]=useState(20);
  const remote=config.provider==='webdav';
  useEffect(()=>{
    let live=true;
    platform.sync.sync(root,{kind:'status'}).then(r=>{
      if(!live)return;
      if(r.error)throw Error(r.message);
      setConfig(r.config);report(r);init(true);
    }).catch(e=>{if(live)warn(String(e))});
    return ()=>{live=false};
  },[root]);
  function update(patch:Partial<SyncConfig>){
    edit(true);preview(undefined);warn('');setConfig(old=>({...old,...patch}));
  }
  async function run(kind:SyncRequest['kind']){
    if(busy&&kind!=='stop')return;
    if(kind==='stop'){await platform.sync.sync(root,{kind}).catch(e=>warn(String(e)));return}
    lock(true);warn('');
    try{
      const req:SyncRequest={kind};
      if(['test','configure','mkdir'].includes(kind)){
        req.config={...config,auto:false,onSave:false,startup:false,onExit:false,paused:false};
        req.keys={password,access:''};
      }
      if(kind==='apply'){
        if(!plan||dirty)throw Error('请先保存并预览同步');
        req.id=plan.id;
        req.approveDeletes=approve;req.approveRisk=approve;
        req.decisions=Object.fromEntries(plan.changes.filter(c=>c.kind==='conflict').map(c=>[c.path,{choice:'both' as const}]));
      }
      const response=await platform.sync.sync(root,req);
      report(response);
      if(response.error)throw Error(response.message);
      if(kind==='configure'||kind==='forget'){secret('');setConfig(response.config);edit(false)}
      preview(response.plan);allow(false);more(20);
      if(kind==='apply')refresh();
    }catch(e){preview(undefined);warn(e instanceof Error?e.message:String(e))}
    finally{lock(false)}
  }
  const risk=plan&&(plan.deletes>0||plan.danger||plan.changes.some(c=>c.kind==='conflict'));
  return <section>
    <h2>同步<small>手动预览后执行</small></h2>
    <div className="phone-card phone-sync">
      <fieldset disabled={!ready||busy}>
        <label>同步方式<select aria-label="同步方式" value={config.provider} onChange={e=>update({provider:e.target.value==='local'?'local':'webdav'})}>
          <option value="local">仅本地存储</option><option value="webdav">WebDAV</option>
        </select></label>
        {remote&&<>
          <label>服务地址<input aria-label="WebDAV 地址" type="url" autoCapitalize="off" value={config.endpoint} placeholder="https://…" onChange={e=>update({endpoint:e.target.value.trim()})}/></label>
          <label>远端目录<input aria-label="远端目录" value={config.prefix} onChange={e=>update({prefix:e.target.value})}/></label>
          <label>用户名<input aria-label="用户名" autoCapitalize="off" value={config.username} onChange={e=>update({username:e.target.value})}/></label>
          <label>密码<input aria-label="WebDAV 密码" autoComplete="new-password" type="password" value={password}
            placeholder={info?.saved==='encrypted'?'留空沿用已保存的凭据':'请输入'} onChange={e=>{secret(e.target.value);update({})}}/></label>
          <div className="phone-pair"><button onClick={()=>void run('test')}>测试连接</button><button onClick={()=>void run('mkdir')}>创建远端目录</button></div>
        </>}
        <div className="phone-pair">
          <button disabled={!dirty} onClick={()=>void run('configure')}>保存设置</button>
          {remote&&<button className="phone-accent" disabled={dirty} onClick={()=>void run('preview')}>预览同步</button>}
        </div>
        {remote&&info&&info.saved!=='none'&&<button className="phone-clear" disabled={dirty} onClick={()=>void run('forget')}>移除本机凭据</button>}
      </fieldset>
      {busy?<button onClick={()=>void run('stop')}>同步处理中 · 停止</button>:<small role="status">{msg||info?.message}</small>}
      {info?.saved==='session'&&<p>系统密钥库不可用，凭据仅在当前会话有效。</p>}
      {plan&&<>
        <p>共 {plan.changes.length} 项变更，{plan.unchanged} 项未变化</p>
        {plan.changes.slice(0,limit).map(c=><p key={c.path}><b>{actions[c.kind]}</b> · {c.path}</p>)}
        {plan.changes.length>limit&&<button onClick={()=>more(limit+20)}>查看其余变更</button>}
        {risk&&<label><input type="checkbox" checked={approve} onChange={e=>allow(e.target.checked)}/>我已核对变更，确认删除 {plan.deletes} 项，冲突文件保留两份</label>}
        {plan.changes.length>0&&<button className="phone-accent" disabled={busy||!!risk&&!approve} onClick={()=>void run('apply')}>执行本次同步</button>}
      </>}
    </div>
  </section>;
}
