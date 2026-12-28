import {invoke} from '@tauri-apps/api/core';
import {onBackButtonPress} from '@tauri-apps/api/app';
import {mobileOS} from './boot.ts';
import type {Workspace} from '../shared/contracts.ts';

export type Library = {workspace:Workspace;id:string;remembered:boolean;fallback?:boolean};
export type Access = {name:string;granted:boolean};
type Registry = {current:string;libraries:{id:string;created:number}[]};
type Transfer = {files:number;skipped:number;bytes:number};

async function call<T>(op:string,...args:string[]):Promise<T>{
  try{return await invoke<T>('mobile_command',{request:{op,args}})}
  catch(error){
    if(error instanceof Error)throw error;
    throw Error(typeof error==='object'&&error&&'message' in error?String(error.message):String(error));
  }
}
export const phone={
  // Register only while the editor is mounted. On a library tab Android
  // handles Back as usual. Failed listener setup leaves the toolbar usable.
  onBack:(handler:()=>void)=>{
    let active=true;
    if(mobileOS!=='android'||!/Android/i.test(navigator.userAgent))return ()=>{};
    const listener=onBackButtonPress(()=>{if(active)handler()}).catch(()=>null);
    return ()=>{
      active=false;
      void listener.then(registration=>registration?.unregister()).catch(()=>{});
    };
  },
  bootstrap:()=>call<Library>('bootstrap'),
  activate:(id:string)=>call<Library>('activate',id),
  libraries:()=>call<Registry>('libraries'),
  access:(op:'grant'|'inspect'|'forget')=>call<Access>(op),
  import:(root:string)=>call<Library&Transfer>('import',root),
  export:(root:string)=>call<Transfer&{name:string}>('export',root),
};
