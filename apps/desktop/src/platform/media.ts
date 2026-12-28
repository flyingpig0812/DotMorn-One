import {invoke} from '@tauri-apps/api/core';
import {boot} from './boot.ts';

// WebKitGTK's GStreamer pipeline cannot resolve a private dt-media URI.
// Keep the seekable streaming scheme everywhere else.
export function bufferedMedia(url:string) {
  return boot?.os==='linux' && url.startsWith('dt-media://localhost/');
}

type Part={data:string;stamp:string;size:number;mime:string};
export async function loadMedia(url:string,signal:AbortSignal){
  if(!bufferedMedia(url))throw Error('媒体预览未授权');
  const token=new URL(url).pathname.slice(1);
  const chunks:Uint8Array<ArrayBuffer>[]=[];
  let offset=0,stamp:string|undefined;
  for(;;){
    signal.throwIfAborted();
    const part=await invoke<Part>('files_command',{request:{op:'media-part',args:[token,offset,stamp]}});
    signal.throwIfAborted();
    const bytes=Uint8Array.from(atob(part.data),c=>c.charCodeAt(0));
    if(!bytes.length||offset+bytes.length>part.size)throw Error('无法读取媒体');
    chunks.push(bytes);
    stamp=part.stamp;
    offset+=bytes.length;
    if(offset===part.size)return new Blob(chunks,{type:part.mime});
  }
}
