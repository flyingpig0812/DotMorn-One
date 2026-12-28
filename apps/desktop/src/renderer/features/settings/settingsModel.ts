import { type ReactNode } from 'react';
import type { VaultSync,SyncPage } from '../sync/use-vault-sync.tsx';
import { type TrayOptions } from '../../../shared/tray.ts';
import { loadFeature } from '../../app/lazy-load.ts';
import { type SaveSettings } from '../../../shared/drafts.ts';
import { readLocal,writeLocal } from '../../lib/local.ts';
import type { Theme } from '../../../shared/theme.ts';
import { commands,initialLayout,cleanLayout,type LayoutPrefs } from '../../../shared/preferences.ts';


export const trayFields:[keyof TrayOptions,string,string,string?][]=[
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
export const About=loadFeature(()=>import('../update/About.tsx'));
export function currentLayout(){return cleanLayout(readLocal('appearance',initialLayout))}
export function arrange(value:LayoutPrefs){
 document.documentElement.dataset.density=value.dense?'compact':'standard';
 document.documentElement.dataset.width=value.width;
}
export const defaults={font:'Microsoft YaHei UI',mono:'Cascadia Mono',size:15,height:1.7,wrap:true,numbers:true};
export function options(){
  const raw=readLocal('editor',defaults),d={...defaults};
  if(typeof raw.font==='string' && raw.font.trim())d.font=raw.font;
  if(typeof raw.mono==='string' && raw.mono.trim())d.mono=raw.mono;
  if(Number.isFinite(raw.size)&&raw.size>=11&&raw.size<=32)d.size=raw.size;
  if(Number.isFinite(raw.height)&&raw.height>=1&&raw.height<=3)d.height=raw.height;
  d.wrap=readLocal('wrap',true);d.numbers=readLocal('numbers',true);
  return d;
}
export function apply(v:typeof defaults,commit=false){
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
export type Keys=Record<string,string>;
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
export type settingsModelProps = {
  initialNetwork?:boolean;initialIndex?:boolean;sync:VaultSync;git:ReactNode;refreshGit:()=>void;startPage?:SyncPage;
  saveTheme: (value: Theme) => Promise<void>;
  layouts: (cancel: () => void) => ReactNode;
  dirty:boolean;saveOptions:SaveSettings;commitSaveOptions:(value:SaveSettings)=>void;manage:()=>void;draftCount:number;hidden:boolean;backups:()=>Promise<boolean>;root:string;theme:Theme;done:(value?:Theme)=>void};

