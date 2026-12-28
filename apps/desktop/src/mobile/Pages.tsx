import {useEffect,useState} from 'react';
import {CalendarDays,Check,ChevronRight,CircleCheck,FileText,Plus,Search,TrendingUp} from 'lucide-react';
import {platform} from '../platform/index.ts';
import type {SearchResult,TaskItem} from '../shared/contracts.ts';
import {metrics,sequence,shift,type Report} from '../shared/statistics.ts';
import type {OpenNote} from './session.ts';

export type Props={root:string;revision:number;refresh:()=>void;error:(e:unknown)=>void;open:(item:OpenNote)=>void};
function Empty({children}:{children:string}){return <p className="phone-empty">{children}</p>}

export function Notes({revision,open,error}:Props){
  const [term,setTerm]=useState(''),[take,more]=useState(50),[results,list]=useState<SearchResult[]>([]);
  const [busy,lock]=useState(false),[loading,loadingNow]=useState(true);
  const [count,total]=useState(0),[adding,show]=useState(false),[title,name]=useState('');
  useEffect(()=>{
    let alive=true;
    const timer=setTimeout(()=>{
      loadingNow(true);
      platform.knowledge.query(term.trim(),'','全部','',take,'修改时间')
        .then(r=>{if(alive){list(r.items);total(r.total)}})
        .catch(e=>{if(alive)error(e)})
        .finally(()=>{if(alive)loadingNow(false)});
    },term?160:10);
    return ()=>{alive=false;clearTimeout(timer)};
  },[term,take,revision,error]);
  async function act(make:()=>Promise<OpenNote>){
    if(busy)return;
    lock(true);
    try{open(await make())}catch(e){error(e)}
    finally{lock(false)}
  }
  return <>
    <div className="phone-search"><Search/><input aria-label="搜索笔记" placeholder="搜索标题和正文" type="search" value={term} onChange={e=>{setTerm(e.target.value);more(50)}}/></div>
    <div className="phone-pair">
      <button className="phone-accent" disabled={busy} onClick={()=>show(!adding)}><Plus/>新建笔记</button>
      <button disabled={busy} onClick={()=>void act(()=>platform.vault.today())}><CalendarDays/>今日笔记</button>
    </div>
    {adding&&<form className="phone-add" onSubmit={e=>{
      e.preventDefault();
      if(title.trim())void act(()=>platform.vault.create(title.trim(),''));
    }}>
      <input aria-label="笔记名称" autoFocus placeholder="笔记名称" required maxLength={128} value={title} onChange={e=>name(e.target.value)}/>
      <button className="phone-accent" disabled={busy||!title.trim()}>新建</button>
    </form>}
    <h2>{term?'搜索结果':'全部笔记'}<small>{loading?'检索中':count+' 篇'}</small></h2>
    <div className="phone-card">
      {results.map(item=><button key={item.path} className="phone-note" disabled={busy} onClick={()=>void act(async()=>{
        const note=await platform.vault.read(item.path);
        if(!note)throw Error('笔记已移动或删除');
        return {path:item.path,note};
      })}>
        <FileText/><span><b>{item.title}</b>
        {item.path.includes('/')&&<small>{item.path.slice(0,item.path.lastIndexOf('/'))}</small>}
        {item.snippet&&<small>{item.snippet}</small>}</span><ChevronRight/>
      </button>)}
      {!results.length&&<Empty>{loading?'正在查找笔记…':term?'没有找到相关笔记':'还没有笔记，可以从今日笔记开始。'}</Empty>}
    </div>
    {count>results.length&&<button onClick={()=>more(n=>n+50)}>加载更多</button>}
  </>;
}

export function Tasks({root,revision,refresh,error}:Props){
  const [items,set]=useState<TaskItem[]>([]),[text,change]=useState(''),[busy,lock]=useState(false);
  const [done,filter]=useState(false),[limit,more]=useState(50);
  useEffect(()=>{
    let live=true;
    platform.tasks.tasks(root).then(list=>{if(live)set(list)}).catch(e=>{if(live)error(e)});
    return ()=>{live=false};
  },[revision,error,root]);
  async function mutate(fn:()=>Promise<boolean>,reset=false){
    if(busy)return;
    lock(true);
    try{
      if(!await fn())throw Error('任务已变化，请刷新后重试');
      if(reset){change('');filter(false)}
    }catch(e){error(e)}finally{lock(false);refresh()}
  }
  const visible=items.filter(t=>t.completed===done);
  return <>
    <form className="phone-add" onSubmit={e=>{
      e.preventDefault();
      if(text.trim())void mutate(()=>platform.tasks.createInboxTask(root,{text:text.trim(),dueDate:null,priority:null,project:null}),true);
    }}>
      <input aria-label="新任务" required maxLength={512} value={text} disabled={busy} placeholder="添加到收件箱" onChange={e=>change(e.target.value)}/>
      <button aria-label="添加任务" className="phone-accent" disabled={busy||!text.trim()}><Plus/></button>
    </form>
    <div className="phone-pair">{[false,true].map(value=><button key={String(value)} aria-pressed={value===done} onClick={()=>{filter(value);more(50)}}>
      {value?'已完成':'进行中'} · {items.filter(t=>t.completed===value).length}
    </button>)}</div>
    <div className="phone-card">
      {visible.slice(0,limit).map(t=><button key={t.path+':'+t.offset} className="phone-note" role="checkbox" aria-checked={t.completed} disabled={busy}
        onClick={()=>void mutate(()=>platform.tasks.setTask({path:t.path,root,revision:t.revision,offset:t.offset,completed:!t.completed}))}>
        <i>{t.completed&&<Check/>}</i><span><b>{t.text}</b><small>{[t.inbox?'收件箱':t.title,t.project,t.dueDate].filter(Boolean).join(' · ')}</small></span>
      </button>)}
      {!visible.length&&<Empty>{done?'还没有完成记录':'当前没有待办任务'}</Empty>}
    </div>
    {visible.length>limit&&<button onClick={()=>more(n=>n+50)}>加载更多</button>}
  </>;
}

export function Statistics({root,revision,error}:Props){
  const [report,set]=useState<Report>();
  const now=new Date(),today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const [picked,select]=useState(''),[skip,setSkip]=useState(0);
  const day=picked||today;
  useEffect(()=>{
    let live=true;
    platform.statistics.statistics(root,{start:shift(today,-364),end:today,today,day,skip,source:'',project:'',repeat:''})
      .then(r=>{if(live)set(r)}).catch(e=>{if(live)error(e)});
    return ()=>{live=false};
  },[root,today,day,skip,revision,error]);
  if(!report)return <Empty>正在汇总完成记录…</Empty>;
  const {recent,previous,streak,best}=metrics(report.days,today);
  const counts=new Map(report.days.map(d=>[d.day,d.count]));
  const trend=sequence(shift(today,-29),today).map(day=>({day,count:counts.get(day)||0}));
  const peak=Math.max(1,...trend.map(d=>d.count));
  return <>
    <div className="phone-metrics">
      <div><CircleCheck/><small>近 7 天完成</small><strong>{recent} 项</strong></div>
      <div><TrendingUp/><small>当前连续</small><strong>{streak} 天</strong></div>
    </div>
    <div className="phone-card phone-insight">
      <h2>完成趋势<small>过去 30 天</small></h2>
      <div className="phone-bars">{trend.map(d=><span key={d.day} title={d.day+' 完成 '+d.count+' 项'} style={{height:Math.max(2,100*d.count/peak)+'%'}} data-active={!!d.count}/>)}</div>
      <p>{trend[0].day.slice(5)}<span>今天</span></p>
      <p>前 7 天完成<span>{previous} 项</span></p>
      <p>最佳连续<span>{best} 天</span></p>
    </div>
    <h2 className="phone-day">完成明细<input type="date" aria-label="查看完成日期" value={day} max={today} onChange={e=>{setSkip(0);select(e.target.value)}}/></h2>
    <div className="phone-card">
      {report.entries.map(t=><div key={t.id} className="phone-note"><CircleCheck/><span><b>{t.title}</b><small>{t.day}</small></span></div>)}
      {!report.entries.length&&<Empty>这一天没有完成记录。</Empty>}
    </div>
    {(counts.get(day)??0)>50&&<div className="phone-pair"><button disabled={!skip} onClick={()=>setSkip(skip-50)}>上一页</button><button disabled={skip+50>=(counts.get(day)??0)} onClick={()=>setSkip(skip+50)}>下一页</button></div>}
    <p className="phone-hint">仅统计有实际完成时间的任务。{report.missing>0?'未计入 '+report.missing+' 条缺少日期的记录。':''}</p>
  </>;
}
