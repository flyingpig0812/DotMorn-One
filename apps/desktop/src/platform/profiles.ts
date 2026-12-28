import {mobileOS} from './boot.ts';
import {invoke,isTauri} from '@tauri-apps/api/core';

export type ProfileStatus={brands:string[];active:string;source:string|null;pending:boolean;rollback:boolean;warning:boolean};
export type Preview={source:string;token:string;count:number;bytes:number;last:string|null;groups:Record<string,number>;skipped:number};
export const nativeDesktop=()=>isTauri()&&!mobileOS;
export const rustNotices=async()=>isTauri()?await invoke<string>('about_command',{request:{op:'notices',args:[]}}):'';
export function profileRequest<T=ProfileStatus>(op:'preview'|'status'|'copy'|'rollback'|'cancel',data:Record<string,unknown>={}){
  return invoke<T>('work_command',{request:{op:'profiles',args:[op,data]}}).catch(e=>{throw Error(e?.message??'无法读取本地迁移记录')});
}
export async function uiProfile(){
  if(!nativeDesktop())return '';
  const id=await invoke<string>('work_command',{request:{op:'profile-id',args:[]}});
  return id?id+'.':'';
}
