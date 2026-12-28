import path from 'node:path';
import {verify,createPublicKey} from 'node:crypto';
import {promises as fs} from 'node:fs';
import {repo,compare,versionPattern,filename,type Kind,type Preferences,type Release,type Asset} from '../../../src/shared/update.ts';
const api='https://api.github.com/repos/flyingpig0812/DotMorn-One/releases';
export function assetUrl(version:string,name:string){return repo+'/releases/download/v'+version+'/'+name}
export function selectRelease(list:any[],channel:Preferences['channel']){
  if(!Array.isArray(list))throw Error('发布列表无效');
  return list.filter(row=>row?.draft===false&&typeof row.tag_name==='string'&&row.tag_name.startsWith('v')&&versionPattern.test(row.tag_name.slice(1))
    &&(channel==='preview'||(!row.prerelease&&!row.tag_name.includes('-'))))
    .map(row=>String(row.tag_name).slice(1)).sort((a,b)=>compare(b,a))[0];
}
async function request(url:string,signal:AbortSignal,offset=0,send=fetch,probe=false){
  for(let i=0;i<5;i++){
    const target=new URL(url);
    if(target.protocol!=='https:'||target.username||target.password||target.port||!['api.github.com','github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(target.hostname))throw Error('拒绝非官方地址');
    const res=await send(target,{signal,credentials:'omit',redirect:'manual',headers:{'User-Agent':'DotMorn-One-Update','Accept-Encoding':'identity',...(probe?{Range:'bytes=0-0'}:offset?{Range:'bytes='+offset+'-'}:{})}});
    if([301,302,303,307,308].includes(res.status)&&res.headers.has('location')){
      await res.body?.cancel();url=new URL(res.headers.get('location')!,target).href;continue;
    }
    if(!res.ok||!res.body){
      await res.body?.cancel();
      throw Error([403,429].includes(res.status)?'GitHub 请求受限，请稍后再试':res.status===404?'该版本未提供签名更新，请前往官方发布页':'更新服务不可用，请稍后重试');
    }
    return res;
  }
  throw Error('更新地址跳转过多');
}
async function read(url:string,max:number,signal:AbortSignal,send:typeof fetch){
  const timeout=AbortSignal.timeout(12000);
  try{return await readBody(url,max,AbortSignal.any([signal,timeout]),send)}
  catch(e){timeout.throwIfAborted();throw e}
}
async function readBody(url:string,max:number,signal:AbortSignal,send:typeof fetch){
  const res=await request(url,signal,0,send);
  const reader=res.body!.getReader();let total=0;
  const chunks:Uint8Array[]=[];
  for(;;){
    const {done,value}=await reader.read();if(done)break;
    if((total+=value.length)>max){await reader.cancel();throw Error('更新信息过大')}
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
export function authenticate(raw:Buffer,sig:Buffer,key:string,current:string,kind:Kind,channel:Preferences['channel'],version:string):Release{
  if(!key)throw Error('当前构建未设置更新公钥，请前往官方发布页');
  const pub=createPublicKey(key);
  if(pub.asymmetricKeyType!=='ed25519'||sig.length!==64||!verify(null,raw,pub,sig))throw Error('更新签名无效，已禁止安装');
  const data=JSON.parse(raw.toString('utf8'));
  if(data.product!=='DotMorn One'||data.platform!=='win32'||data.arch!=='x64'||data.version!==version||compare(version,current)<=0||
    channel==='stable'&&version.includes('-')||!Array.isArray(data.assets))throw Error('产品、平台或版本不匹配');
  const name=filename(version,kind),matches=data.assets.filter((a:any)=>a?.name===name);
  const a=matches[0];
  if(matches.length!==1||!Number.isSafeInteger(a.size)||a.size<1||a.size>2147483648||typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.sha256))throw Error('安装包信息无效');
  return {version,asset:{name,size:a.size,sha256:a.sha256},notes:String(data.notes??'').slice(0,48000),date:String(data.date??'').slice(0,32)};
}
export async function discover(current:string,kind:Kind,channel:Preferences['channel'],key:string,signal:AbortSignal,send=fetch){
  const list=JSON.parse((await read(api+(channel==='stable'?'/latest':'?per_page=50'),4000000,signal,send)).toString('utf8'));
  const version=selectRelease(channel==='stable'?[list]:list,channel);
  if(!version)throw Error('没有匹配的公开版本');
  if(compare(version,current)<=0)return;
  const [raw,sig]=await Promise.all([read(assetUrl(version,'dotmorn-one.json'),262144,signal,send),read(assetUrl(version,'dotmorn-one.json.sig'),128,signal,send)]);
  return {raw,sig,release:authenticate(raw,sig,key,current,kind,channel,version)};
}
// 仅验证公开发布文件能否访问，不写入更新缓存或安装包。
export async function probeRelease(signal:AbortSignal,send:typeof fetch,step:(value:string)=>void,kind:Kind){
  step('版本信息');
  const latest=JSON.parse((await read(api+'/latest',4000000,signal,send)).toString('utf8'));
  const version=selectRelease([latest],'stable');
  if(!version)throw Error('没有匹配的公开版本');
  step('更新清单');
  const manifest=compare(version,'0.12.3')<=0?'latest.json':'dotmorn-one.json';
  await read(assetUrl(version,manifest),262144,signal,send);
  step('签名文件');
  await read(assetUrl(version,manifest+'.sig'),128,signal,send);
  step('安装包下载地址');
  const name=filename(version,kind==='dev'||kind==='unknown'?'setup':kind).replace(/^DotMorn-One-/,compare(version,'0.12.3')<=0?'DotTask-':'DotMorn-One-');
  const res=await request(assetUrl(version,name),signal,0,send,true);
  await res.body?.cancel();
}
export async function transfer(file:string,version:string,asset:Asset,abort:AbortSignal,progress:(bytes:number,speed:number)=>void,send=fetch){
  const st=await fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null});
  if(st&&(!st.isFile()||st.isSymbolicLink()||st.nlink!==1))throw Error('下载缓存路径异常');
  let bytes=st&&st.size<asset.size?st.size:0;
  const disk=await fs.statfs(path.dirname(file));
  if(disk.bavail*disk.bsize<asset.size-bytes+33554432)throw Error('可用空间不足');
  const timer=new AbortController(),signal=AbortSignal.any([abort,timer.signal]);
  let timeout=setTimeout(()=>timer.abort(new DOMException('下载超时','TimeoutError')),30000);
  try{
    const res=await request(assetUrl(version,asset.name),signal,bytes,send);
    if(res.status===200)bytes=0;
    else if(res.status!==206||res.headers.get('content-range')!=='bytes '+bytes+'-'+(asset.size-1)+'/'+asset.size){await res.body!.cancel();throw Error('续传范围无效')}
    if(res.headers.has('content-length')&&Number(res.headers.get('content-length'))!==asset.size-bytes){await res.body!.cancel();throw Error('安装包大小不符')}
    const out=await fs.open(file,st?'r+':'wx');
    try{
      await out.truncate(bytes);
      const reader=res.body!.getReader(),start=Date.now(),base=bytes;
      let last=0;
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        timeout.refresh();signal.throwIfAborted();
        if(bytes+value.length>asset.size){await reader.cancel();throw Error('下载文件超出预期大小')}
        const written=await out.write(value,0,value.length,bytes);
        if(written.bytesWritten!==value.length)throw Error('文件写入未完成');
        bytes+=value.length;
        const now=Date.now();
        if(now-last>220||bytes===asset.size){progress(bytes,(bytes-base)*1000/Math.max(1,now-start));last=now}
      }
      await out.sync();
      if(bytes!==asset.size)throw Error('下载中断');
    }finally{await out.close()}
  }catch(e){timer.signal.throwIfAborted();throw e}finally{clearTimeout(timeout)}
}
