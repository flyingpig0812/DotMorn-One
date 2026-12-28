import {boot,mobileOS} from './boot.ts';
import {editorCommand} from './tauri-clipboard.ts';
import {invoke} from '@tauri-apps/api/core';
import {listen} from '@tauri-apps/api/event';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {createDesktopApi,type Transport} from './transport.ts';

function encode(bytes:Uint8Array){
  let s='';
  for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(s);
}
function decode(value:string){return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}

import {attach, type Branch,type Snapshot,type Progress} from '../shared/background.ts';
import type {Entry} from '../shared/contracts.ts';

// A hidden window can still save, sync or deliver reminders. Request a smaller
// working set without suspending scripts, then restore it on the first input.
// Keep just one timer, even with a continuous stream of pointer movements.
function trackWebviewActivity() {
  const delay = 30_000;
  let lastInput = performance.now();
  let low = false;
  let timer: number | undefined;
  let changes = Promise.resolve();
  const update = (next: boolean) => {
    if (next === low) return;
    low = next;
    changes = changes.then(async () => {
      if (next !== low) return;
      await invoke('tray_command', {request: {op: 'memory', args: [next]}});
    }).catch(() => { /* optional on older WebView2 runtimes */ });
  };
  const check = () => {
    timer = undefined;
    const remaining = delay - (performance.now() - lastInput);
    if (remaining > 0) {
      timer = window.setTimeout(check, Math.ceil(remaining));
    } else {
      update(true);
    }
  };
  const active = () => {
    if (document.hidden) return;
    lastInput = performance.now();
    update(false);
    timer ??= window.setTimeout(check, delay);
  };
  const visibility = () => {
    if (!document.hidden) return active();
    window.clearTimeout(timer);
    timer = undefined;
    update(true);
  };
  document.addEventListener('visibilitychange', visibility);
  for (const event of ['focus', 'keydown', 'input', 'pointerdown', 'pointermove', 'wheel', 'drop']) {
    window.addEventListener(event, active, {capture: true, passive: true});
  }
  visibility();
}

type Handler=Parameters<Transport['on']>[1];
export function tauriApi(){
  const win=getCurrentWindow();
  if (import.meta.env.MODE !== 'mobile' && boot?.os === 'windows' && win.label === 'main') trackWebviewActivity();
  const subscriptions=new Map<Handler,Promise<()=>void>>();
  const mobile=!!mobileOS;
  let taskEpoch=0;
  let tree:Entry[]=[], treeId='', version=0;
  const folders=new Map<string,Entry[]>();
  void listen<[Progress]>('library:progress',({payload:[progress]})=>{
    if(progress.id===treeId)window.dispatchEvent(new CustomEvent('library-progress',{detail:progress}));
  });
  async function watchNotification(handler: Handler) {
    // Subscribe first, then drain the native queue. A cold activation can
    // precede WebView creation, and a warm one can arrive during setup.
    let pending = Promise.resolve();
    const pull = () => {
      pending = pending.then(async () => {
        if (!subscriptions.has(handler)) return;
        const action = await invoke<unknown[] | null>('task_notification_command',
          {request:{op:'take',args:[]}});
        if (action && subscriptions.has(handler)) handler(null,...action);
      }).catch(() => { console.warn('无法读取任务通知激活记录'); });
    };
    const stop = await listen('task-reminder:available', pull);
    pull();
    return stop;
  }
  const transport:Transport={
    async invoke<T>(channel:string,...args:unknown[]):Promise<T>{
      try{
        if(channel==='work:editorClipboard')return await editorCommand(args[0] as 'copy'|'paste'|'cut') as T;
        if(channel==='window:minimize')return await invoke('tray_command',{request:{op:'minimize',args:[]}}) as T;
        if(channel==='window:toggle-maximize')return await win.toggleMaximize() as T;
        if(channel==='window:close')return await win.close() as T;
        if(channel==='window:is-maximized')return await win.isMaximized() as T;
        const [domain,op]=channel.split(':');
        const command=domain.replaceAll('-','_')+'_command';
        if((domain==='base'&&op!=='create')||['knowledge:read-property','knowledge:set-property','knowledge:batch-set-property'].includes(channel)){
          const docs=import.meta.env.MODE==='mobile'?undefined:await import('./tauri-documents.ts');
          if(!docs)throw Error('请在桌面端管理数据库视图和属性');
          const {documentRequest}=docs;
          return await documentRequest(channel,args,(action,...params)=>invoke(command,{request:{op:action,args:params}})) as T;
        }
        if(channel==='knowledge:tasks'){
          const epoch=++taskEpoch;
          const items:unknown[]=[];
          let next:string|null=null;
          do{
            const page:{items:unknown[];next:string|null;total:number}=await invoke('knowledge_command',{request:{op:'tasks-page',args:[args[0],next]}});
            if(taskEpoch!==epoch)throw Error('任务列表已刷新');
            items.push(...page.items);
            next=page.next;
            if(!next&&page.total!==items.length)throw Error('任务列表读取不完整，请重试');
          }while(next);
          return items as T;
        }
        if(channel==='files:assetChunk'&&args[2] instanceof Uint8Array)args[2]=encode(args[2]);
        const delta=channel==='library:jobs'&&Number(args[1])!==Number.MAX_SAFE_INTEGER;
        if(delta){
          if(treeId!==args[0]||args[1]!==version)args[1]=0;
          args[3]=true;
        }
        const result=await invoke<T>(command,{request:{op,args}});
        if(delta&&result){
          const snapshot=result as unknown as Snapshot&{branches?:Branch[];reset?:boolean};
          if(snapshot.branches){
            if(snapshot.reset||snapshot.job.id!==treeId){tree=[];folders.clear();treeId=snapshot.job.id;}
            attach(tree,snapshot.branches,folders);
            version=snapshot.job.version;
            return {job:snapshot.job,cache:snapshot.cache,entries:[...tree]} as T;
          }
        }
        if(channel==='work:closeLibrary'){tree=[];treeId='';version=0;folders.clear()}
        if(channel==='files:pdf'&&typeof result==='string')return decode(result) as T;
        if(channel==='files:assetView'){
          const v=result as {body?:string;parts?:Record<string,string>};
          if(v.body!==undefined)return {...v,body:decode(v.body)} as T;
          if(v.parts)return {...v,parts:Object.fromEntries(Object.entries(v.parts).map(([k,s])=>[k,decode(s)]))} as T;
        }
        return result;
      }catch(e){
        if(e instanceof Error)throw e;
        throw new Error(typeof e==='object'&&e&&'message' in e?String(e.message):String(e));
      }
    },
    on(channel,handler){
      const sub=channel==='window:maximized-changed'
        ?win.onResized(async()=>handler(null,await win.isMaximized()))
        :listen<unknown[]>(channel,event=>handler(null,...event.payload));
      if (channel==='task-reminder:open' && boot?.os==='windows' && !mobile) {
        const queue=watchNotification(handler);
        subscriptions.set(handler,Promise.all([sub,queue]).then(([a,b])=>()=>{a();b();}));
      } else subscriptions.set(handler,sub);
    },
    removeListener(_,handler){
      void subscriptions.get(handler)?.then(stop=>stop());
      subscriptions.delete(handler);
    },
    send(channel){
      if(channel==='window:allow-close')void invoke('allow_close');
    },
  };
  if(!mobile){
    document.addEventListener('mousedown',event=>{
      if(event.button!==0||!(event.target instanceof Element))return;
      if(!event.target.closest('.workbench-bar')||event.target.closest('button,a,input,select,[role="tab"],[contenteditable],.tab-scroll,[draggable="true"]'))return;
      if(event.detail===2)void win.toggleMaximize();else void win.startDragging();
    });
  }
  return createDesktopApi(transport,!mobile&&boot?.os!=='macos');
}
