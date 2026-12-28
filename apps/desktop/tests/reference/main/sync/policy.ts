import {createHash} from 'node:crypto';
import {isInboxFile,isInboxPath} from '../../../../src/shared/contracts.ts';
import {originalAsset,group,restricted} from '../../../../src/shared/attachment-formats.ts';
import {parseCanvas} from '../../../../src/shared/workbench.ts';
import {baseFileLimit} from '../../../../src/shared/bases.ts';
import {defaults,providers,remoteMode,type Category,type SyncConfig,type Change} from '../../../../src/shared/sync.ts';
import {parseDocument} from 'yaml';
import {validateSegment} from '../vault.ts';

export class SyncProblem extends Error {
  retry:boolean;
  constructor(message:string,retry=false){super(message);this.retry=retry}
}
export const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export const missing=(e:unknown)=>(e as NodeJS.ErrnoException)?.code==='ENOENT';
export function issue(e:unknown){
  if(e instanceof SyncProblem)return e;
  const code=(e as NodeJS.ErrnoException)?.code;
  if(code==='ENOSPC')return new SyncProblem('磁盘空间不足，释放空间后重试。');
  if(code==='EPERM'||code==='EACCES'||code==='EROFS')return new SyncProblem('没有文件读写权限，检查目录或占用情况。');
  if(code==='EBUSY'||code==='EMFILE')return new SyncProblem('文件正被占用，请稍后重试。',true);
  return new SyncProblem('无法完成文件操作。请检查目录、磁盘和文件状态后重新预览。');
}
export function remoteIssue(status:number):SyncProblem{
  if(status===401)return new SyncProblem('认证失败，请重新填写凭据。');
  if(status===403||status===405)return new SyncProblem('访问被拒绝，请检查账号、读写和删除权限。');
  if(status===412)return new SyncProblem('远端版本已变化，请重新预览。');
  if(status===409||status===423)return new SyncProblem('远端存在冲突或被锁定，请重新预览。');
  if(status===404)return new SyncProblem('远端目录、存储桶或文件不存在，请检查目标。');
  if(status===507)return new SyncProblem('远端空间不足，请释放空间。');
  if(status===413)return new SyncProblem('远端拒绝了过大的文件。');
  if(status===0||status===408||status===429||status>=500)return new SyncProblem('连接中断、超时或服务暂不可用。',true);
  return new SyncProblem('远端请求未完成（HTTP '+status+'），请检查服务配置。');
}
export function safeName(name:string){
  if(!name||name.length>1600||name.split('/').length>60)throw new SyncProblem('路径过长或为空。');
  try{name.split('/').forEach(validateSegment)}catch{throw new SyncProblem('发现不安全的文件路径，已停止同步。')}
  return name;
}
export const folded=(n:string)=>n.normalize('NFC').toLowerCase();
export function checkNames(paths:Iterable<string>){
  const seen=new Map<string,string>(),files=new Set<string>(),dirs=new Set<string>();
  for(const item of paths){
    let part='';
    for(const segment of safeName(item).split('/')){
      part=part?part+'/'+segment:segment;
      const id=folded(part),old=seen.get(id);
      if((old&&old!==part)||(part!==item?files:dirs).has(id))throw new SyncProblem('发现同名文件、大小写或目录冲突，先在库外核对名称。');
      seen.set(id,part);(part===item?files:dirs).add(id);
    }
  }
}
export function cleanConfig(input:SyncConfig){
  const cfg={...defaults};
  if(!input||!Object.hasOwn(providers,input.provider))throw new SyncProblem('请选择同步方式。');
  for(const key of Object.keys(cfg) as (keyof SyncConfig)[]){
    const v=key==='extendedAssets'?input[key]??false:input[key];
    if(typeof v!==typeof cfg[key]||typeof v==='string'&&(v.length>2048||v.includes('\0')))throw new SyncProblem('同步设置无效。');
    Object.assign(cfg,{[key]:typeof v==='string'?v.trim():v});
  }
  if(!Number.isInteger(cfg.minutes)||cfg.minutes<1||cfg.minutes>1440)throw new SyncProblem('同步间隔须在 1 到 1440 分钟之间。');
  if(!remoteMode(cfg.provider)){
    cfg.username=cfg.endpoint=cfg.bucket='';cfg.prefix=defaults.prefix;
  }else{
    let url:URL;
    try{url=new URL(cfg.endpoint)}catch{throw new SyncProblem('请填写完整的服务地址。')}
    if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))
      throw new SyncProblem('请使用 HTTPS，本机测试可使用回环地址。');
    if(!url.hostname||url.username||url.password||url.search||url.hash||/[?#\\]/.test(cfg.endpoint))throw new SyncProblem('地址中不能包含凭据、查询或片段。');
    cfg.endpoint=url.href.replace(/\/+$/,'');
    cfg.prefix=cfg.prefix.replace(/^\/+|\/+$/g,'');
    if(cfg.prefix)safeName(cfg.prefix);
    if(cfg.provider==='s3'){
      cfg.username='';
      if(!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(cfg.bucket)||cfg.bucket.includes('..')||!/^[\w-]{1,64}$/.test(cfg.region))throw new SyncProblem('请检查桶名和区域。');
    }else{
      cfg.bucket='';
      if(!cfg.username||/[:\r\n]/.test(cfg.username))throw new SyncProblem('请填写有效的 WebDAV 用户名。');
    }
  }
  if(cfg.provider==='git'&&(!cfg.message||cfg.message.length>200))throw new SyncProblem('提交说明请输入 1 到 200 个字符。');
  if(cfg.ignore.split(/\r?\n/).length>100)throw new SyncProblem('最多设置 100 条排除规则。');
  if(!cfg.notes&&!cfg.assets&&!cfg.bases&&!cfg.tasks&&!cfg.canvas)throw new SyncProblem('请至少选择一类文件。');
  return cfg;
}
export const identity=(c:SyncConfig)=>hash(JSON.stringify([c.provider,c.endpoint,c.bucket,c.region,c.username,c.prefix]));
export const target=(c:SyncConfig)=>hash(JSON.stringify([identity(c),c.notes,c.tasks,c.assets,c.canvas,c.bases,c.ignore,...(c.extendedAssets?[true]:[])]));
export const textFile=(name:string)=>/\.(md|base|canvas|txt|csv|json)$/i.test(name);
export function maxSize(file:string){
  return /\.base$/i.test(file)?baseFileLimit:/\.(md|canvas)$/i.test(file)?4*1024**2:128*1024**2;
}
export function withinLimit(file:string,size:number){
  if(!Number.isSafeInteger(size)||size<0||size>maxSize(file))throw new SyncProblem('文件大小未知或超出限制，请检查文件或加入排除规则。');
}
export const skipFolder=(s:string)=>s.startsWith('.')||/^(node_modules|__macosx|thumbs\.db|desktop\.ini|backups?|cache|drafts|local-history|credentials|secrets|备份|回收站)$/i.test(s);
export function category(file:string,managed=false):Category|undefined{
  if(/\.md$/i.test(file))return managed?'tasks':'notes';
  if(/\.canvas$/i.test(file))return 'canvas';
  if(/\.base$/i.test(file))return 'bases';
  if(originalAsset(file))return 'assets';
  if(group(file)&&!restricted(file))return 'extendedAssets';
}
export function scope(c:SyncConfig){
  const rules=c.ignore.split(/\r?\n/).map(s=>s.trim().replaceAll('\\','/').replace(/^\/|\/$/g,'')).filter(Boolean);
  return (file:string,managed?:boolean)=>{
    const kind=category(file,managed);
    if(kind==='extendedAssets'&&(!c.assets||c.provider==='git'))return false;
    if(!kind||!(managed===undefined&&isInboxPath(file)?c.tasks||c.notes:c[kind]))return false;
    if(file.split('/').some(skipFolder)||/(?:^|\/)(?:credentials?|secrets?|tokens?|auth|service[-_]account|config|settings|passwords?)(?:[. -]|$)|\.(?:bak|tmp|old)\./i.test(file))return false;
    const n=folded(file);
    return !rules.some(raw=>{
      const rule=folded(raw).replace(/\/\*\*$/,'');
      if(rule.startsWith('*.'))return n.endsWith(rule.slice(1));
      return n===rule||n.startsWith(rule+'/')||!rule.includes('/')&&n.split('/').includes(rule);
    });
  };
}
export function validateBody(file:string,data:Buffer,managed=false){
  withinLimit(file,data.length);
  if(!/\.(md|canvas|base)$/i.test(file))return false;
  try{
    const source=new TextDecoder('utf-8',{fatal:true}).decode(data);
    if(source.includes('\0'))throw Error();
    if(/\.canvas$/i.test(file))parseCanvas(source);
    if(/\.base$/i.test(file)){
      const doc=parseDocument(source,{strict:true});
      const value=doc.toJS({maxAliasCount:50});
      if(doc.errors.length||!value||typeof value!=='object'||Array.isArray(value)||value.views!==undefined&&!Array.isArray(value.views))throw Error();
    }
    if(managed&&!isInboxFile(file,source))throw Error();
    return isInboxFile(file,source);
  }catch{throw new SyncProblem('笔记编码、白板、数据库格式或任务收件箱标记异常，已停止写入。')}
}
export type Stamp={hash:string;size:number;managed:boolean;stamp:string;tag:string};
export type Index=Map<string,Stamp>;
export type RemoteEntry={size:number;tag:string;folder?:boolean};
export function difference(base:Index,local:Index,remote:Index){
  const changes:Change[]=[],settled:Index=new Map();
  const all=new Set([...local.keys(),...remote.keys(),...base.keys()]);
  checkNames(all);
  let deletes=0;
  for(const path of all){
    const b=base.get(path),l=local.get(path),r=remote.get(path);
    if(l?.hash===r?.hash){
      if(l&&r)settled.set(path,{...l,tag:r.tag});
      continue;
    }
    const kind=!b?(l&&r?'conflict':l?'upload':'download'):
      b.hash===l?.hash?(r?'download':'removeLocal'):b.hash===r?.hash?(l?'upload':'removeRemote'):'conflict';
    if(kind==='removeRemote'||kind==='removeLocal')deletes++;
    changes.push({path,kind,local:!!l,remote:!!r,size:Math.max(l?.size??0,r?.size??0)});
  }
  // 唯一的旧名称和新名称只作提示。先复制并核实，再由用户批准删除旧名称。
  for(const [remove,add,side] of [['removeLocal','download',remote],['removeRemote','upload',local]] as const){
    const moved=new Map<string,Change|null>(),added=new Set<string>();
    for(const item of changes)if(item.kind===remove){
      const h=base.get(item.path)!.hash;moved.set(h,moved.has(h)?null:item);
    }
    for(const item of changes)if(item.kind===add&&!base.has(item.path)){
      const h=side.get(item.path)!.hash,old=moved.get(h);
      if(old){if(added.has(h))delete old.renamed;else old.renamed=item.path;added.add(h)}
    }
  }
  const empty=!!base.size&&(!local.size||!remote.size);
  return {settled,changes,unchanged:settled.size,deletes,empty,danger:empty||deletes>=10||deletes>0&&deletes*10>=base.size};
}
