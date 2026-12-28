import {Agent,ProxyAgent} from 'undici';
import {isIP} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {defaults,validateNetwork,type NetworkSettings} from '../../../src/shared/network.ts';

let current=defaults;
let resolveSystem: (url:string)=>Promise<string>=async()=>'DIRECT';
export function configureNetwork(settings:NetworkSettings,resolver?:typeof resolveSystem){
  current=validateNetwork(settings);
  if(resolver)resolveSystem=resolver;
}
export function networkSettings(){return {...current}}

export function localAddress(host:string):boolean{
  const h=host.toLowerCase().replace(/^\[|\]$|\.$/g,'');
  if(h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local'))return true;
  if(isIP(h)===6){
    const mapped=h.match(/^::ffff:([a-f0-9]+):([a-f0-9]+)$/);
    if(mapped)return localAddress(mapped.slice(1).flatMap(n=>[parseInt(n,16)>>8,parseInt(n,16)&255]).join('.'));
    return h==='::1'||h==='::'||/^(?:f[cd]..|fe[89ab].):/.test(h);
  }
  return isIP(h)===4 && /^(?:127|10|0|192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01]))\./.test(h);
}

// undefined 保留同步客户端原有行为，空字符串强制直连。
export async function route(url:string,prefs=current):Promise<string|undefined>{
  const target=new URL(url);
  if(prefs.mode==='direct'||prefs.bypassLocal&&localAddress(target.hostname))return '';
  if(prefs.mode==='auto')return undefined;
  if(prefs.mode==='custom')return prefs.proxy;
  target.username=target.password=target.search=target.hash='';
  try{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const result=await Promise.race([resolveSystem(target.href),new Promise<never>((_,reject)=>{
      timer=setTimeout(reject,3000);
    })]).finally(()=>clearTimeout(timer));
    const first=result.split(';')[0].trim();
    if(first==='DIRECT')return '';
    const match=/^(PROXY|HTTP|HTTPS|SOCKS5)\s+(\S+)$/i.exec(first);
    if(match)return validateNetwork({...prefs,mode:'custom',proxy:(match[1]==='PROXY'?'http':match[1].toLowerCase())+'://'+match[2]}).proxy;
  }catch{}
  throw Error('无法解析系统代理，请检查网络设置');
}

export function transport(proxy?:string){
  const dispatcher=proxy===undefined?undefined:proxy?new ProxyAgent({uri:proxy,proxyTunnel:false}):new Agent();
  return {
    send:(input:Parameters<typeof fetch>[0],init?:RequestInit)=>fetch(input,dispatcher?{...init,dispatcher} as RequestInit:init),
    close:()=>{void dispatcher?.destroy().catch(()=>{})}
  };
}

export function networkFailure(e:unknown):string{
  const err=e as {name?:string;code?:string;cause?:{code?:string};message?:string};
  const code=err?.cause?.code||err?.code||'';
  if(err?.name==='TimeoutError'||/^(?:ETIMEDOUT|UND_ERR_(?:CONNECT|HEADERS|BODY)_TIMEOUT)$/.test(code))return '连接超时';
  if(['ENOTFOUND','EAI_AGAIN'].includes(code))return '域名解析失败';
  if(err?.message==='下载中断'||/^(?:ECONNRESET|ECONNREFUSED|EPIPE|EHOSTUNREACH|ENETUNREACH|ECONNABORTED|UND_ERR_SOCKET)$/.test(code))return '连接失败或中断';
  return '';
}
export function updateError(e:unknown){
  const code=String((e as any)?.cause?.code??(e as any)?.code??'');
  if(/CERT|TLS|SSL|SELF_SIGNED/.test(code))return '安全连接失败，请检查证书和系统时间';
  if(code==='UND_ERR_PRX_TLS')return '代理安全连接失败，请检查代理证书';
  if(code==='ENOSPC')return '磁盘空间不足';
  if(['EPERM','EACCES'].includes(code))return '无法写入更新文件，请检查文件权限';
  return networkFailure(e)||(e instanceof Error&&/^[\u4e00-\u9fff]|^GitHub/.test(e.message)?e.message:'更新请求失败，请检查网络设置或发布信息');
}

// 每次操作独立管理连接。重定向后重新解析目的地，避免将代理写入全局会话。
export async function usingRoute<T>(prefs:NetworkSettings,work:(send:typeof fetch)=>Promise<T>,base=fetch,onRoute?:(url:string,proxy:string)=>void){
  const pool=new Map<string,ReturnType<typeof transport>>();
  try{
    return await work(async(input,init)=>{
      const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
      const proxy=await route(url,prefs)??'';
      init?.signal?.throwIfAborted();
      onRoute?.(url,proxy);
      if(base!==fetch)return base(input,init);
      if(!pool.has(proxy))pool.set(proxy,transport(proxy));
      return pool.get(proxy)!.send(input,init);
    });
  }finally{for(const item of pool.values())item.close()}
}

export async function withUpdateNetwork<T>(phase:'check'|'download',signal:AbortSignal,
  work:(send:typeof fetch,signal:AbortSignal)=>Promise<T>,notice:(message:string)=>void,base=fetch){
  const prefs=networkSettings(),auto=prefs.mode==='auto';
  let mode:NetworkSettings['mode']=auto?'direct':prefs.mode;
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(phase==='check'?50000:3600000)]);
  let usedProxy=false;
  for(let attempt=0;;attempt++){
    const scope=new AbortController();
    const abort=AbortSignal.any([deadline,scope.signal]);
    let target='';
    try{
      deadline.throwIfAborted();
      return await usingRoute({...prefs,mode},send=>work(send,abort),base,(url,proxy)=>{target=url;usedProxy||=!!proxy});
    }catch(e){
      signal.throwIfAborted();
      const reason=networkFailure(e);
      if(!reason)throw e;
      if(deadline.aborted||attempt>=(phase==='check'?2:3)){
        const label=auto?(usedProxy?'直连和系统代理均未成功':'直连失败，未检测到可用系统代理'):mode==='custom'?'自定义代理连接失败':mode==='system'?'系统网络连接失败':'直连失败';
        throw Error(label+'（'+reason+'）');
      }
      scope.abort();
      const fallback=auto&&mode==='direct'&&target&&await route(target,{...prefs,mode:'system'}).catch(()=>'');
      signal.throwIfAborted();
      if(fallback){
        mode='system';
        notice('直连失败，正在尝试系统代理…');
      }else{
        notice(reason+'，正在重试 '+(attempt+1)+'/'+(phase==='check'?2:3));
        await delay(800*2**attempt,undefined,{signal:deadline});
      }
    }finally{scope.abort()}
  }
}
