import {lazy,Suspense,useCallback,useEffect,useState} from 'react';
import {NotebookText,ListChecks,ChartNoAxesCombined,Settings2,Palette,X} from 'lucide-react';
import {platform} from '../platform/index.ts';
import {phone,type Library} from '../platform/mobile.ts';
import {applyTheme} from '../renderer/features/settings/theme.ts';
import type {Theme} from '../shared/theme.ts';
import type {Progress} from '../shared/background.ts';
import type {OpenNote} from './session.ts';
import {Notes,Tasks,Statistics} from './Pages.tsx';
import {Settings} from './Settings.tsx';
import './mobile.css';

const Editor=lazy(()=>import('./PhoneEditor.tsx'));
const pages=[
  {title:'笔记',icon:NotebookText},
  {title:'任务',icon:ListChecks},
  {title:'统计',icon:ChartNoAxesCombined},
  {title:'我的',icon:Settings2},
];
export function Mobile({initialTheme}:{initialTheme:Theme}){
  const [current,set]=useState<Library>(),[theme,change]=useState(initialTheme);
  const [page,go]=useState(0),[file,edit]=useState<OpenNote>();
  const [message,notice]=useState(''),[job,status]=useState<Progress>();
  const [revision,bump]=useState(1),[attempt,retry]=useState(0);
  const refresh=useCallback(()=>bump(n=>n+1),[]);
  const error=useCallback((e:unknown)=>notice(e instanceof Error?e.message:String(e)),[]);
  const open=useCallback((item:OpenNote)=>{notice('');edit(item)},[]);
  const activate=useCallback((lib:Library,reason='')=>{
    set(lib);status(undefined);go(0);edit(undefined);refresh();
    notice(lib.fallback?'上次的笔记库不可用，已打开默认笔记库。':!lib.remembered?'本次选择未能保存。':reason);
  },[refresh]);
  useEffect(()=>{
    let live=true;
    phone.bootstrap().then(lib=>{if(live)activate(lib)}).catch(e=>{if(live)error(e)});
    return ()=>{live=false};
  },[attempt,error,activate]);
  useEffect(()=>{
    const fit=()=>document.documentElement.style.setProperty('--phone-height',(window.visualViewport?.height??window.innerHeight)+'px');
    fit();
    window.visualViewport?.addEventListener('resize',fit);
    return ()=>window.visualViewport?.removeEventListener('resize',fit);
  },[]);
  useEffect(()=>{
    if(!current)return;
    let live=true,timer:ReturnType<typeof setTimeout>|undefined,previous='',event:ReturnType<typeof setTimeout>|undefined;
    const {jobId,root}=current.workspace;
    const check=async()=>{
      if(!jobId||!live)return;
      try{
        const snap=await platform.library.background(jobId,Number.MAX_SAFE_INTEGER);
        if(!snap||!live)return;
        const {job}=snap;
        status(job);
        const signature=[job.phase,job.state,job.version].join('|');
        if(signature!==previous){previous=signature;refresh()}
        timer=setTimeout(check,job.state==='进行中'?650:6000);
      }catch(e){if(live)error(e)}
    };
    const index=platform.library.onIndexChanged(active=>{
      if(active===root&&live&&!event)event=setTimeout(()=>{event=undefined;if(live)refresh()},450);
    });
    const resume=()=>{if(!document.hidden)refresh()};
    document.addEventListener('visibilitychange',resume);
    void check();
    return ()=>{live=false;clearTimeout(timer);clearTimeout(event);index();document.removeEventListener('visibilitychange',resume)};
  },[current,refresh,error]);
  useEffect(()=>{
    if(!file)return platform.shell.onCloseRequested(()=>platform.shell.allowClose());
  },[file]);
  async function choose(value:Theme){
    try{await platform.shell.setTheme(value);applyTheme(value);change(value)}
    catch(e){error(e)}
  }
  const props={root:current?.workspace.root||'',error,revision,refresh,open};
  const next:Record<Theme,Theme>={dark:'light',light:'lavender',lavender:'dark'};
  return <div className="phone">
    {file&&current?<Suspense fallback={<p className="phone-empty">正在打开编辑器…</p>}>
      <Editor key={file.path} file={file} root={props.root} back={()=>{edit(undefined);go(0);refresh()}} switchTo={open}/>
    </Suspense>:<>
      <header className="phone-bar"><div><small>DotMorn One</small><h1>{pages[page].title}</h1></div>
        <button className="theme-trigger" aria-label="切换主题" onClick={()=>void choose(next[theme])}><Palette/></button>
      </header>
      {message&&<div role="status" className="phone-warning"><span>{message}</span><button aria-label="收起通知" onClick={()=>notice('')}><X/></button></div>}
      {job?.state==='进行中'&&<div className="phone-progress">{job.phase} · {job.total?job.done+' / '+job.total:'已发现 '+job.found+' 个文件'}</div>}
      {job&&(job.state==='失败'||job.state==='部分完成')&&<div className="phone-warning">{job.phase} · {job.state}，请检查本机空间和目录权限。</div>}
      <main className="phone-main" key={page+':'+current?.id}>
        {!current?(message?<button onClick={()=>{notice('');retry(attempt+1)}}>重新打开</button>:<p className="phone-empty">正在打开本机笔记库…</p>):
          page===0?<Notes {...props}/>:page===1?<Tasks {...props}/>:page===2?<Statistics {...props}/>:
          <Settings {...props} theme={theme} changeTheme={choose} activate={activate}/>}
      </main>
      <nav className="phone-nav" aria-label="主导航">
        {pages.map(({title,icon:Icon},i)=><button key={title} aria-current={page===i?'page':undefined} disabled={!current} onClick={()=>{go(i);refresh();notice('')}}><Icon/>{title}</button>)}
      </nav>
    </>}
  </div>;
}
