import {promises as fs,createReadStream} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {validateSegment,type Vault} from './vault.ts';
import {assetFolder,type AssetRule} from '../../../src/shared/library.ts';
import {errors,MiB,imageFile,type Options,type Meta} from '../../../src/shared/attachment-formats.ts';
import {relativeLink} from './references.ts';
import {leaves} from './catalog.ts';
import type {Attachment} from '../../../src/shared/file-management.ts';

export async function digestFile(file:string){
 const h=createHash('sha256');
 for await(const chunk of createReadStream(file))h.update(chunk);
 return h.digest('hex');
}
type Batch={root:string;note:string;dir:string;folder:string;items:Meta[];sizes:number[];options:Options;last:number};
const batches=new Map<string,Batch>();
export async function discard(id:string){
 const b=batches.get(id);if(!b)return;
 batches.delete(id);
 await fs.rm(b.dir,{recursive:true,force:true});
}
setInterval(()=>{for(const [id,b] of batches)if(Date.now()-b.last>1800000)void discard(id).catch(()=>{})},60000).unref();
export async function startBatch(v:Vault,note:string,items:Meta[],rule:AssetRule,options:Options){
 if(!['Assets','here','named'].includes(rule)||!Array.isArray(items)||batches.size>=3)throw Error('无效目录或导入任务过多');
 if(note){if(!/\.md$/i.test(note))throw Error('请选择 Markdown 笔记');await v.resolve(note)}
 const issues=errors(items,options);
 const folder=rule==='Assets'?options.folder:note?assetFolder(note,rule):'Assets';
 if(rule==='Assets'&&!folder)throw Error('请指定附件目录');
 for(const name of [...items.map(i=>i.name),...(folder?folder.split('/'):[])])try{validateSegment(name)}catch{issues.push('无效文件名 '+name)}
 if(issues.length)throw Error(issues.join('\n'));
 const id=randomUUID(),dir=await fs.mkdtemp(path.join(tmpdir(),'DotMorn-One-import-'));
 batches.set(id,{root:v.root,note,dir,folder,items,sizes:items.map(()=>0),options,last:Date.now()});
 return id;
}
function batch(v:Vault,id:string){
 const b=batches.get(id);if(!b||b.root!==v.root)throw Error('导入已取消或笔记库已切换');b.last=Date.now();return b;
}
export async function chunk(v:Vault,id:string,index:number,data:Uint8Array){
 const b=batch(v,id);
 if(!Number.isInteger(index)||!b.items[index]||!(data instanceof Uint8Array)||data.length>MiB||b.sizes[index]+data.length>b.items[index].size)throw Error('附件分块无效');
 b.sizes[index]+=data.length;
 await fs.appendFile(path.join(b.dir,String(index)),data);
}
export async function finishBatch(v:Vault,id:string,ask:(message:string)=>Promise<boolean>){
 const b=batch(v,id),results:Attachment[]=[],created:{file:string;hash:string}[]=[];
 try{
 if(b.note)await v.resolve(b.note);
 let dir=v.root,rel='';
 if(b.folder)for(const name of b.folder.split('/')){
 rel=rel?rel+'/'+name:name;
 await fs.mkdir(await v.resolve(rel,true)).catch(e=>{if(e.code!=='EEXIST')throw e});
 dir=await v.resolve(rel);
 }
 const candidates=new Map<number,string[]>();
 async function remember(p:string){
 const st=await fs.stat(await v.resolve(p));
 if(st.isFile()){const a=candidates.get(st.size)??[];a.push(p);candidates.set(st.size,a)}
 }
 const suffixes=new Set(b.items.map(f=>path.extname(f.name).toLowerCase()));
 if(['ask','reuse'].includes(b.options.duplicate))for(const e of leaves(await v.list()))if(!e.managed&&suffixes.has(path.extname(e.path).toLowerCase()))await remember(e.path).catch(()=>{});
 for(const [i,item] of b.items.entries()){
 batch(v,id);
 const tmp=path.join(b.dir,String(i));
 if((await fs.stat(tmp)).size!==item.size)throw Error('附件传输不完整');
 const hash=await digestFile(tmp),ext=path.extname(item.name);
 let target='';
 for(const file of candidates.get(item.size)??[]){
 if(path.extname(file).toLowerCase()!==ext.toLowerCase()||await digestFile(await v.resolve(file))!==hash)continue;
 if(b.options.duplicate==='reuse'||await ask(item.name+' 与 '+file+' 内容相同，是否复用已有文件？取消则保留副本。'))target=file;
 break;
 }
 if(!target){
 for(let n=0;n<10000;n++){
 const name=n?item.name.slice(0,-ext.length)+' ('+n+')'+ext:item.name;
 const p=b.folder?b.folder+'/'+name:name;
 const out=await v.resolve(p,true);
 if(path.dirname(out)!==dir)throw Error('附件目录发生变化');
 try{await fs.copyFile(tmp,out,1)}
 catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;
 if(!n&&(b.options.collision==='skip'||b.options.collision==='ask'&&!await ask(name+' 已存在。是否自动重命名？取消则跳过。')))break;
 continue}
 created.push({file:p,hash});target=p;
 if(b.options.duplicate!=='copy')await remember(p);
 break;
 }
 }
 if(target)results.push({path:relativeLink(b.note||'root.md',target),label:path.basename(target),image:imageFile(target)});
 }
 return results;
 }catch(e){
 for(const entry of created)try{const p=await v.resolve(entry.file);if(await digestFile(p)===entry.hash)await fs.unlink(p)}catch{}
 throw e;
 }finally{await discard(id)}
}
