import {ProfileMigration} from './ProfileMigration.tsx';
import {platform as hostPlatform} from '../platform/index.ts';
import {SettingsNavigation, PresetField, SettingsConfirm} from './SettingsNavigation.tsx';
import {Choice} from './UpdateDialog.tsx';
import {IndexSettings} from './Background.tsx';
import {MarkdownSettings} from './MarkdownSettings.tsx';
import {Suspense,lazy,type ReactNode} from 'react';
import type {VaultSync,SyncPage} from './use-vault-sync.tsx';
import type {SyncConfig,SyncKeys} from '../shared/sync.ts';
const McpSettings=lazy(()=>import('./McpSettings.tsx'));
import {trayOptions,type TrayOptions} from '../shared/tray.ts';
const trayFields:[keyof TrayOptions,string,string,string?][]=[
  ['lowMemory','低内存模式','减少 WebView2 页面合成占用。若高分屏滚动不够流畅，可关闭。完全退出并重启后生效。','窗口渲染'],
  ['startup','开机自动启动','登录系统后自动运行 DotMorn One。','启动'],
  ['quiet','开机启动时隐藏到托盘','手动启动仍会显示主窗口。'],
  ['enabled','显示系统托盘图标','右键图标可打开快捷菜单。','系统托盘'],
  ['close','关闭窗口时隐藏到托盘','点击关闭按钮后继续在后台运行。'],
  ['minimize','最小化时隐藏到托盘','隐藏任务栏中的主窗口。'],
  ['counts','显示任务统计','显示今日到期和逾期的未完成任务数量。'],
  ['status','显示同步状态','显示当前笔记库的同步情况。'],
  ['reminders','后台任务提醒','继续接收已启用的任务提醒。','后台运行'],
  ['sync','后台自动同步','沿用当前笔记库的自动同步设置。'],
  ['confirm','完全退出前确认','停止后台运行前询问一次。','退出'],
];
const SyncSettings=lazy(()=>import('./SyncSettings.tsx'));
import {defaultRestore, restorePreferences} from '../shared/workspace-view.ts';
import {loadFeature} from './lazy-load.ts';
const About=loadFeature(()=>import('./About.tsx'));
import { useEffect, useState } from 'react';
import {SavePreferences} from './SaveSettings.tsx';
import {defaultSaves,type SaveSettings} from '../shared/drafts.ts';
import { Settings2, X } from 'lucide-react';
import {AssetPrefs,settings as assetSettings} from './attachment-ui.tsx';
import { readLocal, writeLocal } from './local.ts';
import { ThemeCards } from './ThemePicker.tsx';
import { applyTheme } from './theme.ts';
import type { Theme } from '../shared/theme.ts';
import { treeSorts } from './TreeTools.tsx';

import {languageGroups} from './code-languages.ts';
import {commands,conflict,controls,optionalRail,currentTheme,initialLayout,cleanLayout,preferenceFile,type LayoutPrefs} from '../shared/preferences.ts';
export {commands};
export function currentLayout(){return cleanLayout(readLocal('appearance',initialLayout))}
function arrange(value:LayoutPrefs){
 document.documentElement.dataset.density=value.dense?'compact':'standard';
 document.documentElement.dataset.width=value.width;
}
const defaults={font:'Microsoft YaHei UI',mono:'Cascadia Mono',size:15,height:1.7,wrap:true,numbers:true};
function options(){
  const raw=readLocal('editor',defaults),d={...defaults};
  if(typeof raw.font==='string' && raw.font.trim())d.font=raw.font;
  if(typeof raw.mono==='string' && raw.mono.trim())d.mono=raw.mono;
  if(Number.isFinite(raw.size)&&raw.size>=11&&raw.size<=32)d.size=raw.size;
  if(Number.isFinite(raw.height)&&raw.height>=1&&raw.height<=3)d.height=raw.height;
  d.wrap=readLocal('wrap',true);d.numbers=readLocal('numbers',true);
  return d;
}
function apply(v:typeof defaults,commit=false){
  const style=document.documentElement.style;
  style.setProperty('--note-font',JSON.stringify(v.font)+',system-ui');
  style.setProperty('--mono',JSON.stringify(v.mono)+',Consolas,monospace');
  style.setProperty('--note-font-size',v.size+'px');
  style.setProperty('--note-line',String(v.height));
  return !commit || writeLocal('wrap',v.wrap)&&writeLocal('numbers',v.numbers);
}
export function initDisplay(){
  if(!readLocal('pre-0.36',false)){
    const backup={editor:options(),keys:bindings(),layout:currentLayout()};
    if(writeLocal('original-0.36',backup))writeLocal('pre-0.36',true);
  }
  apply(options());arrange(currentLayout())
}
type Keys=Record<string,string>;
export function bindings(){
  const v=readLocal<Keys>('bindings',{});
  return Object.fromEntries(commands.map(([id,,,def])=>[id,typeof v[id]==='string' && (!v[id]||/^(Ctrl|Alt)\+/.test(v[id]))?v[id]:def])) as Keys;
}
export function combo(e:Pick<KeyboardEvent,'ctrlKey'|'metaKey'|'shiftKey'|'altKey'|'key'>) {
  if(!e.key || !e.ctrlKey&&!e.metaKey&&!e.altKey || ['Shift','Alt','Control','Meta'].includes(e.key))return '';
  return (e.ctrlKey||e.metaKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+e.key.toUpperCase();
}
export function command(e:KeyboardEvent,tasks:boolean){
  const value=combo(e);if(!value)return;
  const keys=bindings();
  return commands.find(([id,,scope])=>keys[id]===value && (scope==='全局'||scope===(tasks?'任务':'笔记')))?.[0];
}
import {NetworkPanel} from './NetworkPanel.tsx';
import {validateNetwork,type NetworkSettings} from '../shared/network.ts';

export function Settings({saveTheme,initialNetwork,initialIndex,dirty,root,theme,done,backups,hidden,saveOptions,commitSaveOptions,manage,draftCount,layouts,sync,git,refreshGit,startPage}:{
  initialNetwork?:boolean;initialIndex?:boolean;sync:VaultSync;git:ReactNode;refreshGit:()=>void;startPage?:SyncPage;
  saveTheme: (value: Theme) => Promise<void>;
  layouts: (cancel: () => void) => ReactNode;
  dirty:boolean;saveOptions:SaveSettings;commitSaveOptions:(value:SaveSettings)=>void;manage:()=>void;draftCount:number;hidden:boolean;backups:()=>Promise<boolean>;root:string;theme:Theme;done:(value?:Theme)=>void}){
  const [reset,askReset]=useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [assetOpts,opts]=useState(()=>assetSettings(root||""));
  const [assetRule,rule]=useState(readLocal<string>('asset:'+root,'Assets'));
  const [compress,compressSet]=useState(readLocal('compress:'+root,false));
  const [language,setLanguage]=useState(readLocal<string>('defaultCode','recent'));
  useEffect(()=>{if(initialNetwork)show('网络与代理')},[initialNetwork]);
  const [network,setNetwork]=useState<NetworkSettings>();
  const [networkChanged,touchNetwork]=useState(false);
  useEffect(()=>{void hostPlatform.sync.getNetwork().then(setNetwork).catch(()=>error('无法读取网络配置。'))},[]);
  const [saving,setSaving]=useState(saveOptions);
  const [tray,updateTray]=useState<TrayOptions>();
  const [changedTray,markTray]=useState(false);
  useEffect(()=>{void hostPlatform.shell.getTray().then(updateTray).catch(()=>error('无法读取启动与退出设置。'))},[]);
  const [restore,setRestore]=useState(()=>restorePreferences(readLocal('workspaceRestore',defaultRestore)));
  const [showLayouts,toggleLayouts]=useState(false);
  const [initial]=useState(options),[v,change]=useState(initial),[palette,color]=useState(theme);
  const [keys,bind]=useState(bindings),[locate,loc]=useState(readLocal('locate:'+root,true));
  const [order,sort]=useState(readLocal('sort:'+root,0)),[err,error]=useState(''),[tab,show]=useState(initialIndex?'索引与性能':startPage?'数据同步':'外观与主题');
  const [indexDraft,changeIndex]=useState<import('./Background.tsx').IndexDraft>();
  const [form,edit]=useState<{config:SyncConfig;keys:SyncKeys}>();
  const [mcpDraft,editMcp]=useState<import('../shared/mcp.ts').Policy>();
  async function applySync(){
    if(!form)return true;
    const result=await sync.request({kind:'configure',...form});
    if(result.error){error(result.message);show('数据同步');return false}
    error('');edit(undefined);return true;
  }
  const [base]=useState(currentLayout),[look,choose]=useState(base),[needle,search]=useState('');
  const [pending,preview]=useState<ReturnType<typeof preferenceFile>>();
  const [light,systemLight]=useState(()=>matchMedia('(prefers-color-scheme: light)').matches);
  const actual=currentTheme(look.system,palette,light);
  const portable=()=>preferenceFile({version:1,theme:palette,keys,layout:look});
  useEffect(()=>{
    const media=matchMedia('(prefers-color-scheme: light)'),sync=()=>systemLight(media.matches);
    const back=document.activeElement as HTMLElement;
    media.addEventListener('change',sync);document.querySelector<HTMLElement>('.prefs header button')?.focus();
    return ()=>{media.removeEventListener('change',sync);if(back?.isConnected)back.focus()};
  },[]);
  useEffect(()=>{apply(v);applyTheme(actual);arrange(look)},[v,actual,look]);
  const cancel=()=>{apply(initial);applyTheme(theme);arrange(base);done()};
  function assign(id:string,value:string,scope:string){
    const reason=conflict(id,value,keys);
    if(reason){error(reason);return}
    error('');bind({...keys,[id]:value});
  }
  async function save(){
    if(submitting) return;
    setSubmitting(true);
    try { await commitSettings(); }
    finally { setSubmitting(false); }
  }
  async function commitSettings(){
    if(networkChanged&&network){
      try{validateNetwork(network)}catch(e){error((e as Error).message);show('网络与代理');return}
    }
    if(root&&(assetOpts.single>assetOpts.total||assetOpts.folder.split('/').some(p=>!p||p.startsWith('.')||/[\\:*?"<>|]|[. ]$/.test(p)))){error('请检查附件目录及大小限制');show('附件管理');return}
    if(!v.font.trim()||!v.mono.trim()||v.size<11||v.size>32||v.height<1||v.height>3){error('请检查字体、字号和行高');show('编辑器设置');return}
    if(mcpDraft){
      try{await hostPlatform.integrations.mcp({op:'save',policy:mcpDraft});editMcp(undefined)}
      catch(e){error((e as Error).message);show('MCP 与 AI 工具');return}
    }
    if(!await applySync())return;
    try{
      if(root&&(!writeLocal('attachments:'+root,assetOpts)||!writeLocal('asset:'+root,assetRule)||!writeLocal('compress:'+root,compress))||!writeLocal('defaultCode',language)||!apply(v,true)||!writeLocal('bindings',keys)||!writeLocal('editor',v)||root&&(!writeLocal('sort:'+root,order)||!writeLocal('locate:'+root,locate))) throw Error();
      if(!writeLocal('workspaceRestore',restore))throw Error();
      await hostPlatform.history.setSaveSettings(saving);
      if(changedTray&&tray){
        try{await hostPlatform.shell.setTray(tray)}
        catch(e){error(String(e));show('启动与退出');return}
      }
      if(indexDraft){
        await hostPlatform.library.indexPrefs(indexDraft.id,indexDraft.value);
        writeLocal('job-progress',indexDraft.visible);
      }
      if(networkChanged&&network)await hostPlatform.sync.saveNetwork(network);
      // Finish the fallible services first. On a failed theme write keep
      // the stored system preference consistent with the previous palette.
      if(!writeLocal('appearance',look))throw Error();
      try{await saveTheme(actual)}
      catch(e){writeLocal('appearance',base);throw e}
      commitSaveOptions(saving);done(actual);
    }catch{error('本机偏好保存失败，请检查配置目录。')}
  }
  return <div className="modal-layer" style={hidden?{display:'none'}:undefined}><section className="modal prefs" inert={submitting} aria-busy={submitting} role="dialog" aria-label="设置" aria-modal="true"
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape')cancel()}}>
    <header><Settings2 size={19}/><strong>设置</strong><button className="icon-button" aria-label="关闭设置" onClick={cancel}><X size={16}/></button></header>
    <div className="pref-body"><SettingsNavigation tab={tab} show={show} backups={root?async()=>{
      error("");if(!await backups())error("笔记未能保存，请先处理草稿或外部修改。")
    }:undefined}/>
    <div key={tab} className="pref-content" role="region" aria-label={tab}>
    <h2>{tab}</h2>
    {tab==='网络与代理'?network?<NetworkPanel value={network} change={value=>{setNetwork(value);touchNetwork(true);error('')}}/>:<p>正在读取网络配置…</p>:tab==='附件管理'?root?<>{root&&<><div className="att-row">新附件目录<Choice title="新附件目录" value={assetRule} change={rule} options={{Assets:'统一目录',here:'笔记所在目录',named:'同名子目录'}}/></div>
        <p>例如　{assetRule==='Assets'?assetOpts.folder+'/截图.png':assetRule==='named'?'日记/今天.assets/截图.png':'日记/截图.png'} · 已有附件保留原位</p>
        <label>粘贴前选择图片压缩<input type="checkbox" checked={compress} onChange={e=>compressSet(e.target.checked)}/></label></>}<AssetPrefs o={assetOpts} set={opts}/></>:<p>请先打开笔记库</p>:tab==='Markdown'?<>
      <label>新建代码块<select value={language} onChange={e=>setLanguage(e.target.value)}>
        <option value="recent">记住上次选择</option>{languageGroups.flatMap(g=>g.options).map(l=><option key={l.value} value={l.value}>{l.label}</option>)}
      </select></label>
      <MarkdownSettings/></>:tab==='启动与退出'?tray?trayFields.map(([key,label,help,title])=>{
        if(key==='lowMemory'&&typeof tray.lowMemory!=='boolean')return null;
        if(key==='close')return <fieldset className="close-choice" key={key}>
          <legend>点击主窗口右上角 × 时</legend>
          {[false,true].map(hide=>{
            const text=hide?'隐藏到系统托盘':'直接退出程序';
            return <label key={text}>
              <input type="radio" name="close-action" aria-label={text} checked={tray.close===hide}
                disabled={hide&&!tray.enabled} onChange={()=>{markTray(true);updateTray({...tray,close:hide})}}/>
              <span>{text}<small>{hide?(tray.enabled?'保留当前窗口，后台提醒和同步按设置运行。':'请先开启「显示系统托盘图标」。'):'检查未保存的内容后退出，停止后台提醒和同步。'}</small></span>
            </label>
          })}
        </fieldset>
        const disabled=(key==='quiet'&&!tray.startup)||(!tray.enabled&&!['enabled','startup','confirm','lowMemory'].includes(key));
        return <div key={key}>{title&&<h3>{title}</h3>}<label style={{opacity:disabled?.55:1}}>
          <span>{label}<small style={{display:'block',color:'var(--muted)'}}>{help}</small></span>
          <input type="checkbox" aria-label={label} disabled={disabled} checked={tray[key]}
            onChange={e=>{markTray(true);updateTray(trayOptions({...tray,[key]:e.target.checked}))}}/>
        </label></div>
      }):<p>正在读取本机设置…</p>:tab==='MCP 与 AI 工具'?<Suspense fallback={<p>正在读取 MCP 配置…</p>}><McpSettings root={root} draft={mcpDraft} edit={editMcp}/></Suspense>:tab==='数据同步'?root?<Suspense fallback={<p>正在读取同步设置…</p>}><SyncSettings sync={sync} git={git} refreshGit={refreshGit}
      startPage={startPage} form={form} edit={edit} apply={applySync}/></Suspense>:<p>请先打开要设置同步的笔记库。</p>:tab==='关于与更新'?<Suspense fallback={<p>正在读取版本信息…</p>}><About dirty={dirty} network={()=>show("网络与代理")}/></Suspense>:tab==='工具条与侧栏'?<>
       <h3>编辑工具条</h3><p>取消勾选后可从“更多编辑操作”使用。</p>
       {look.tools.map((n,i)=><div className="pref-tool" key={n}><label><input type="checkbox" checked={!look.omit.includes(n)} onChange={e=>choose({...look,omit:e.target.checked?look.omit.filter(a=>a!==n):[...look.omit,n]})}/>{n}</label>
       {[-1,1].map(d=><button className="button" key={d} aria-label={(d<0?'上移':'下移')+n} disabled={!look.tools[i+d]} onClick={()=>{const tools=look.tools.slice();tools.splice(i,1);tools.splice(i+d,0,n);choose({...look,tools})}}>{d<0?'↑':'↓'}</button>)}</div>)}
       <h3>侧栏</h3><p>笔记、任务、设置和主题入口始终保留。</p>
       {optionalRail.map(n=><label key={n}>{n}<input type="checkbox" checked={!look.rail.includes(n)} onChange={e=>choose({...look,rail:e.target.checked?look.rail.filter(a=>a!==n):[...look.rail,n]})}/></label>)}
       <button className="button" onClick={()=>choose({...look,tools:controls,omit:[],rail:[]})}>恢复工具条与侧栏</button>
      </>:tab==='索引与性能'?<IndexSettings draft={indexDraft} change={changeIndex}/>:tab==='偏好迁移'?<>
      <ProfileMigration/>
      <h3>导入或导出本机偏好</h3><p>仅共享主题、宽度、密度、工具条、侧栏和快捷键。忽略未知字段，其他设备信息留在本机。</p>
      <button className="button" onClick={()=>{
       try{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(portable(),null,2)],{type:'application/json'}));link.download='DotMorn-One-preferences.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)}catch(e){error((e as Error).message)}
      }}>导出偏好</button>
      <label>导入偏好<input type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];preview(undefined);error('');if(!f)return;try{if(f.size>65536)throw Error('文件过大');preview(preferenceFile(JSON.parse(await f.text())))}catch(x){error(x instanceof SyntaxError?'偏好文件格式无效':(x as Error).message)}}}/></label>
      {pending&&<><h3>待应用的变更</h3>{([['主题',palette,pending.theme],['跟随系统',look.system,pending.layout.system],['宽度',look.width,pending.layout.width],['紧凑',look.dense,pending.layout.dense],['工具顺序',look.tools,pending.layout.tools],['隐藏工具',look.omit,pending.layout.omit],['隐藏侧栏',look.rail,pending.layout.rail],...commands.map(([id,n])=>[n,keys[id],pending.keys[id]])] as const)
       .filter(([,a,b])=>String(a)!==String(b)).map(([n,a,b])=><p key={String(n)}>{String(n)}　{String(a)||'空'} → {String(b)||'空'}</p>)}
       <button className="button" onClick={()=>{color(pending.theme);choose(pending.layout);bind(pending.keys);preview(undefined);show('外观与主题')}}>载入预览，保存设置后生效</button></>}
      </>:tab==='保存与恢复'?<SavePreferences value={saving} onChange={setSaving} count={draftCount} manage={manage} available={!!root}/>:tab=== '外观与主题'?<>
      <h3>颜色主题</h3>
      <ThemeCards value={look.system ? 'system' : palette} select={id => {
        choose({ ...look, system: id === 'system' });
        if (id !== 'system') color(id);
      }} />
      <label>紧凑界面<input type="checkbox" checked={look.dense} onChange={e=>choose({...look,dense:e.target.checked})}/></label>
      </>:tab==='编辑器设置'?<>
      <h3>阅读与排版</h3>
      <label>阅读与编辑宽度<select aria-label="阅读与编辑宽度" aria-describedby="width-hint" value={look.width} onChange={e=>choose({...look,width:e.target.value as LayoutPrefs['width']})}>{['固定','舒适','全宽'].map(w=><option key={w}>{w}</option>)}</select></label>
      <p id="width-hint" className="width-hint">{{
        '全宽':'随窗格展开，两侧各留 12 像素，适合代码和表格。',
        '舒适':'正文居中，左右留白随窗口宽度调整。',
        '固定':'正文居中，宽度最多 720 像素。'
      }[look.width]}</p>
      <PresetField label="正文字体" value={v.font} choices={['Microsoft YaHei UI','Microsoft YaHei','DengXian','SimSun','Segoe UI','Arial']} change={font=>change({...v,font})}/>
      <PresetField label="代码字体" value={v.mono} choices={['Cascadia Mono','Cascadia Code','Consolas','Courier New','JetBrains Mono','Fira Code']} change={mono=>change({...v,mono})}/>
      <PresetField label="字号（11–32）" value={v.size} choices={Array.from({length:22},(_,i)=>String(i+11))} numeric={{min:11,max:32,step:1}} change={size=>change({...v,size:+size})}/>
      <PresetField label="行高（1–3）" value={v.height} choices={Array.from({length:21},(_,i)=>String((i+10)/10))} numeric={{min:1,max:3,step:0.1}} change={height=>change({...v,height:+height})}/>
      <p className="pref-help">可直接输入本机字体名称。未安装的字体会自动回退。</p>
      <h3>编辑行为</h3>
      <label>显示行号<input type="checkbox" checked={v.numbers} onChange={e=>change({...v,numbers:e.target.checked})}/></label>
      <label>自动换行<input type="checkbox" checked={v.wrap} onChange={e=>change({...v,wrap:e.target.checked})}/></label>
      <div className="markdown-body pref-sample">用笔记记录想法。 <code>const value = 42</code></div>
      </>:tab==='工作区布局'?<>
      <h3>启动时恢复</h3>
      <label>启动时恢复上次打开的标签<input type="checkbox" checked={restore.tabs}
        onChange={e=>setRestore({...restore,tabs:e.target.checked})}/></label>
      <label>记住侧栏宽度和分屏状态<input type="checkbox" checked={restore.layout}
        onChange={e=>setRestore({...restore,layout:e.target.checked})}/></label>
      <p className="pref-help">拖动侧栏边缘调整宽度，双击恢复默认宽度。分屏中的笔记随标签一起恢复。</p>
      <div className="pref-actions">
        <button type="button" className="button" disabled={!root} aria-expanded={showLayouts}
          onClick={()=>toggleLayouts(!showLayouts)}>管理已保存的布局</button>
        <button type="button" className="button" onClick={async()=>{
          try { await hostPlatform.workspace.resetWindows(); error(''); } catch { error('窗口位置重置失败，请重试。'); }
        }}>重置窗口位置</button>
      </div>
      {showLayouts && root && layouts(cancel)}</>:tab==='快捷键'?<>
      <p>选中按键框后按组合键。系统级快录在任务清单单独设置。</p>
      <input type="search" placeholder="搜索命令、作用域或按键" value={needle} onChange={e=>search(e.target.value)}/>
      {commands.filter(([id,n,a])=>(n+a+keys[id]).toLowerCase().includes(needle.toLowerCase())).map(([id,name,area,def])=><div className="binding" key={id}>
        <span>{name}<small>{area} · 默认 {def}</small></span>
        <input readOnly value={keys[id]} aria-label={name+'快捷键'} onKeyDown={e=>{
          if(e.key==='Tab'||e.key==='Escape'||e.nativeEvent.isComposing)return;
          e.preventDefault();e.stopPropagation();const next=combo(e);if(next)assign(id,next,area);
        }}/><button className="button" onClick={()=>assign(id,'',area)}>清除</button>
        <button className="button" onClick={()=>assign(id,def,area)}>重置</button></div>)}</>:<>
        <h3>当前笔记库</h3><p>{root||'请先打开笔记库'}</p>

        <label>自动定位当前笔记<input type="checkbox" checked={locate} onChange={e=>loc(e.target.checked)}/></label>
        <label>默认排序<select value={order} onChange={e=>sort(+e.target.value)}>{treeSorts.map((name,i)=><option key={i} value={i}>{name}</option>)}</select></label>
      </>}
    </div></div>
    {err&&<p className="modal-error">{err}</p>}
    <div className="modal-actions">
      <button className="button" onClick={()=>askReset(true)}>恢复默认设置</button>
      {reset&&<SettingsConfirm cancel={()=>askReset(false)} accept={()=>{
        askReset(false);
        setSaving(defaultSaves);setRestore(defaultRestore);choose(initialLayout);change(defaults);color('dark');loc(true);sort(0);bind(Object.fromEntries(commands.map(([id,,,d])=>[id,d])));error('')}}>恢复本机外观、编辑、保存、快捷键以及当前库排序和定位设置？笔记、历史与收藏均保留。</SettingsConfirm>}
      <button className="button" onClick={cancel}>取消</button><button className="button primary" onClick={save}>{submitting?'正在保存…':'保存设置'}</button>
    </div>
  </section></div>
}
