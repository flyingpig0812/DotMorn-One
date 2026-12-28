import type {SyncConfig,SyncKeys} from '../../../../src/shared/sync.ts';
import {route,transport} from '../network.ts';
import {randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {XMLParser,XMLValidator} from 'fast-xml-parser';
import {SyncProblem,remoteIssue,safeName,skipFolder,type RemoteEntry} from './policy.ts';

export interface Remote {
  list():Promise<Map<string,RemoteEntry>>;
  browse():Promise<string[]>;
  mkdir(path:string):Promise<void>;
  stat(path:string):Promise<RemoteEntry|undefined>;
  read(path:string,tag:string):Promise<AsyncIterable<Uint8Array>>;
  write(path:string,source:string|Buffer,size:number,tag?:string):Promise<string>;
  remove(path:string,tag:string):Promise<void>;
  close():void;
}
export async function connect(c:SyncConfig,keys:SyncKeys,signal:AbortSignal):Promise<Remote>{
  if(!keys.password||c.provider==='s3'&&!keys.access)throw new SyncProblem('请填写凭据。仅本次会话保存的凭据需要重新输入。');
  const proxy=await route(c.endpoint);
  if(c.provider==='s3'){
    const {S3Remote}=await import('./s3.ts');
    return new S3Remote(c,keys,signal,proxy);
  }
  return new DavRemote(c,keys,signal,proxy);
}
export function strong(tag?:string){
  if(!tag||!/^"[^"\r\n]+"$/.test(tag))throw new SyncProblem('目标未提供强 ETag，已停用不安全的覆盖与删除。');
  return tag;
}
export function assertFresh(actual:RemoteEntry|undefined,expected?:RemoteEntry){
  if(actual?.tag!==expected?.tag||actual?.size!==expected?.size)throw remoteIssue(412);
}
// 只在专用的随机探测对象上验证条件请求，不触碰同名的既有对象。
export async function probe(client:Remote){
  const name='DotMorn-One-check-'+randomUUID()+'.tmp',body=Buffer.from('DotMorn One');
  let tag=await client.write(name,body,body.length);
  const mustReject=async(op:()=>Promise<unknown>)=>{
    try{await op()}catch(e){if(e instanceof SyncProblem&&e.message===remoteIssue(412).message)return;throw e}
    throw new SyncProblem('服务忽略条件请求，无法安全同步。');
  };
  try{
    const remote=await client.stat(name);
    if(remote?.tag!==tag||remote.size!==body.length)throw remoteIssue(412);
    const pieces:Uint8Array[]=[];
    for await(const part of await client.read(name,tag)){if(part.length>1024||pieces.length>32)throw remoteIssue(412);pieces.push(part)}
    if(!Buffer.concat(pieces).equals(body))throw remoteIssue(412);
    await mustReject(()=>client.write(name,body,body.length));
    const mismatch='"'+randomUUID()+'"';
    await mustReject(()=>client.write(name,body,body.length,mismatch));
    await mustReject(()=>client.remove(name,mismatch));
    tag=await client.write(name,body,body.length,tag);
  }finally{
    if((await client.stat(name))?.tag===tag)await client.remove(name,tag);
  }
}
const array=(v:any):any[]=>Array.isArray(v)?v:v===undefined?[]:[v];
const propBody='<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getetag/></d:prop></d:propfind>';
const parser=new XMLParser({removeNSPrefix:true,parseTagValue:false,trimValues:true,ignoreAttributes:true});
export class DavRemote implements Remote{
  config:SyncConfig;auth:string;signal:AbortSignal;dirs=new Set<string>();
  private client:ReturnType<typeof transport>;
  constructor(c:SyncConfig,k:SyncKeys,signal:AbortSignal,proxy?:string){
    this.client=transport(proxy);
    this.config=c;this.signal=signal;this.auth='Basic '+Buffer.from(c.username+':'+k.password).toString('base64');
  }
  close(){this.client.close()}
  private url(file:string){
    return this.config.endpoint+'/'+file.split('/').map(encodeURIComponent).join('/');
  }
  private full(name:string){return [this.config.prefix,name].filter(Boolean).join('/')}
  private async call(method:string,file:string,headers:Record<string,string>={},body?:unknown,allowed:number[]=[]){
    const init={method,headers:{...headers,Authorization:this.auth},redirect:'error',body,duplex:'half',
      signal:AbortSignal.any([this.signal,AbortSignal.timeout(120000)])} as RequestInit;
    let response:Response;
    try{response=await this.client.send(this.url(file),init)}catch{throw remoteIssue(0)}
    if(!response.ok&&!allowed.includes(response.status)){
      await response.body?.cancel();throw remoteIssue(response.status);
    }
    if(!['GET','PROPFIND'].includes(method))await response.body?.cancel();
    return response;
  }
  private async children(dir:string){
    const requestPath=dir?dir+'/':'';
    const res=await this.call('PROPFIND',requestPath,{Depth:'1','Content-Type':'application/xml; charset=utf-8'},propBody);
    const invalid=()=>new SyncProblem('WebDAV 目录响应不完整，已停止同步。');
    if(res.status!==207||!res.body)throw invalid();
    const data:Uint8Array[]=[];let count=0;
    for await(const chunk of res.body as unknown as AsyncIterable<Uint8Array>){
      count+=chunk.length;if(count>32*1024**2)throw invalid();data.push(chunk);
    }
    const xml=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(data));
    if(/<!DOCTYPE|<!ENTITY/i.test(xml)||XMLValidator.validate(xml)!==true)throw invalid();
    const rows=array(parser.parse(xml)?.multistatus?.response);
    const here=new URL(this.url(requestPath)),base=decodeURIComponent(here.pathname).replace(/\/$/,'');
    const items=new Map<string,RemoteEntry>();let found=false;
    for(const row of rows){
      if(!row.href||/%2f|%5c|(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(row.href))throw invalid();
      const link=new URL(row.href,here);
      if(link.origin!==here.origin||link.search||link.hash||link.username||link.password)throw invalid();
      const pathname=decodeURIComponent(link.pathname).replace(/\/$/,'');
      const props=array(row.propstat).filter(x=>/\s200\b/.test(x.status)).map(x=>x.prop);
      if(!props.length)throw invalid();
      const prop=Object.assign({},...props),folder=prop.resourcetype?.collection!==undefined;
      if(pathname===base){if(!folder)throw invalid();found=true;continue}
      if(!pathname.startsWith(base+'/'))throw invalid();
      const name=pathname.slice(base.length+1);
      if(!name||name.includes('/')||items.has(name))throw invalid();
      if(skipFolder(name))continue;
      safeName(name);
      items.set(name,{folder,size:folder?0:Number(prop.getcontentlength),tag:prop.getetag||''});
    }
    if(!found)throw invalid();
    this.dirs.add(dir);
    return items;
  }
  async browse(){
    return [...await this.children(this.config.prefix)].filter(([,v])=>v.folder).map(([name])=>this.full(name));
  }
  async list(){
    const out=new Map<string,RemoteEntry>(),pending=[''];
    while(pending.length){
      const dir=pending.pop()!;
      for(const [name,item] of await this.children(this.full(dir))){
        const rel=safeName(dir?dir+'/'+name:name);
        if(item.folder)pending.push(rel);else out.set(rel,item);
      }
    }
    return out;
  }
  async mkdir(dir:string){
    if(!dir)return;
    let partial='';
    for(const segment of safeName(dir).split('/')){
      partial=partial?partial+'/'+segment:segment;
      if(!this.dirs.has(partial)){
        const response=await this.call('MKCOL',partial+'/',{},undefined,[405]);
        if(response.status===405)await this.children(partial);
        this.dirs.add(partial);
      }
    }
  }
  async stat(file:string){
    const res=await this.call('HEAD',this.full(file),{},undefined,[404]);
    if(res.status===404)return;
    return {tag:strong(res.headers.get('etag')||''),size:Number(res.headers.get('content-length')??NaN)};
  }
  async read(file:string,tag:string){
    const res=await this.call('GET',this.full(file),{'If-Match':strong(tag),'Accept-Encoding':'identity'});
    if(!res.body||res.headers.get('etag')!==tag){await res.body?.cancel();throw remoteIssue(412)}
    return res.body as unknown as AsyncIterable<Uint8Array>;
  }
  async write(file:string,source:string|Buffer,size:number,tag?:string){
    const full=this.full(file);
    await this.mkdir(full.split('/').slice(0,-1).join('/'));
    const res=await this.call('PUT',full,{'Content-Length':String(size),'Content-Type':'application/octet-stream',
      ...(tag?{'If-Match':strong(tag)}:{'If-None-Match':'*'})},typeof source==='string'?createReadStream(source):source);
    return strong(res.headers.get('etag')||'');
  }
  async remove(file:string,tag:string){await this.call('DELETE',this.full(file),{'If-Match':strong(tag)})}
}
