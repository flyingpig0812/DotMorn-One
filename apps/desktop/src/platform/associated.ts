import {invoke,isTauri} from '@tauri-apps/api/core';
import {listen} from '@tauri-apps/api/event';
import type {Workspace} from '../shared/contracts.ts';

type Incoming={root:string;path:string;workspace?:Workspace};
const available=()=>isTauri()&&!/android|iphone|ipad/i.test(navigator.userAgent);

export async function hasFileRequest(){
  return available()&&await invoke<boolean>('work_command',{request:{op:'has-associated',args:[]}});
}

export function onFileRequest(wake:()=>void){
  if(!available())return;
  let alive=true;
  const stop=listen('work:open-file',()=>{if(alive)wake()});
  void stop.then(()=>hasFileRequest()).then(ready=>{if(ready&&alive)wake()}).catch(()=>{});
  return ()=>{alive=false;void stop.then(f=>f())};
}

export const takeFileRequest=()=>invoke<Incoming|null>('work_command',{request:{op:'open-associated',args:[]}});
