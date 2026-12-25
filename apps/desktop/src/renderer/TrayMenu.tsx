import {useLayoutEffect,useState,useRef} from 'react';
import {House,FilePlus2,ListPlus,CalendarDays,Clock3,AlarmClock,RefreshCw,Settings,Power,type LucideIcon} from 'lucide-react';
import type {TrayCommand,TrayModel} from '../shared/tray.ts';
import {applyTheme} from './theme.ts';
import './tray-menu.css';

declare global {
  interface Window {
    trayMenu?:{listen(cb:(model:TrayModel)=>void):void;choose(cmd:TrayCommand|'dismiss'):void;resize(height:number):void};
  }
}
export function TrayMenu(){
  const api=window.trayMenu!;
  const [model,set]=useState<TrayModel>();
  const panel=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>api.listen(set),[]);
  useLayoutEffect(()=>{
    if(!model||!panel.current)return;
    applyTheme(model.theme);
    const el=panel.current;
    api.resize(el.getBoundingClientRect().height);
    const buttons=()=>Array.from(el.querySelectorAll('button:not(:disabled)')) as HTMLButtonElement[];
    function key(e:KeyboardEvent){
      if(e.key==='Escape')api.choose('dismiss');
      if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
      e.preventDefault();
      const items=buttons(),i=items.indexOf(document.activeElement as HTMLButtonElement);
      const last=items.length-1;
      items[e.key==='Home'?0:e.key==='End'?last:e.key==='ArrowDown'?(i+1)%items.length:i<=0?last:i-1].focus();
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[model]);
  if(!model)return null;
  function action(cmd:TrayCommand,Icon:LucideIcon,label:string,count?:number){
    const m=model!;
    return <button type="button" disabled={cmd==='sync'?!m.canSync:!m.name&&!['open','settings','update','quit'].includes(cmd)}
      onClick={()=>api.choose(cmd)} data-command={cmd}>
      <Icon size={18}/><span>{label}</span>{count!==undefined&&<b>{count}</b>}
    </button>;
  }
  return <div ref={panel} className="dt-tray" style={{fontFamily:model.font||undefined,fontSize:14*model.scale,
    '--tray-color':model.accent||'var(--accent)'} as React.CSSProperties}>
    <header><img src="./dotmorn-one.svg" alt=""/><div><strong>DotMorn One</strong><small>{model.name||'未打开笔记库'}</small></div></header>
    <hr/>{action('open',House,'打开 DotMorn One')}{action('note',FilePlus2,'快速新建笔记')}
    {action('task',ListPlus,'快速添加任务')}{action('daily',CalendarDays,'打开今日笔记')}
    {model.counts!==undefined&&<><hr/>{action('today',Clock3,'今日待办',model.counts?.dueToday)}
      {action('overdue',AlarmClock,'逾期任务',model.counts?.overdue)}</>}
    <hr/>{action('sync',RefreshCw,model.conflict?'处理同步冲突':'立即同步')}
    {model.caption&&<small className="dt-sync-caption">{model.caption}</small>}
    {model.updateVersion&&action('update',RefreshCw,'安装 v'+model.updateVersion)}
    {action('settings',Settings,'设置')}<hr/>{action('quit',Power,'退出 DotMorn One')}
  </div>;
}
