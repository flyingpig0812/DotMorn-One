import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {hash,missing,SyncProblem,safeName,withinLimit,type Stamp,type Index} from './policy.ts';

export async function atomic(name:string,data:string|Buffer){
  const tmp=name+'.'+randomUUID()+'.tmp';
  try{
    await fs.writeFile(tmp,data,{flag:'wx',flush:true,mode:0o600});
    await fs.rename(tmp,name);
  }finally{await fs.unlink(tmp).catch(()=>{})}
}
export async function directory(root:string){
  await fs.mkdir(root,{recursive:true});
  if((await fs.lstat(root)).isSymbolicLink()||await fs.realpath(root)!==root)throw new SyncProblem('同步配置目录不能是目录联接。');
  return root;
}
export async function optional(file:string){
  try{
    const stat=await fs.lstat(file);
    if(stat.isSymbolicLink()||!stat.isFile())throw new SyncProblem('同步配置路径异常。');
    return await fs.readFile(file,'utf8');
  }catch(e){if(!missing(e))throw e}
}
const line=(data:unknown)=>{
  const body=JSON.stringify(data);
  return hash(body)+' '+body+'\n';
};
// 快照和逐文件完成日志共用一个文件，只有校验成功的完整日志才能作为删除依据。
export class Baseline{
  dir:string;file:string;data:Index=new Map();first=true;
  constructor(dir:string){this.dir=dir;this.file=path.join(dir,'state.log')}
  async load(){
    const raw=await optional(this.file);
    if(raw===undefined)return;
    try{
      if(!raw.endsWith('\n'))throw Error();
      const rows=raw.slice(0,-1).split('\n');
      for(const [i,row] of rows.entries()){
        const text=row.slice(65);
        if(row.slice(0,64)!==hash(text))throw Error();
        const parsed=JSON.parse(text);
        if(i===0&&parsed.version!==1)throw Error();
        for(const [name,info] of (i===0?parsed.entries:[parsed])){
          safeName(name);
          if(info===null){this.data.delete(name);continue}
          if(!/^[a-f0-9]{64}$/.test(info.hash)||typeof info.stamp!=='string'||typeof info.tag!=='string'||typeof info.managed!=='boolean')throw Error();
          withinLimit(name,info.size);this.data.set(name,info);
        }
      }
      this.first=false;
    }catch{throw new SyncProblem('同步基线损坏，已禁止写入。请备份后重建基线并手动预览。')}
  }
  async reset(){
    try{await fs.rename(this.file,this.file+'.damaged-'+randomUUID())}catch(e){if(!missing(e))throw e}
  }
  async save(){
    await atomic(this.file,line({version:1,entries:[...this.data]}));
    this.first=false;
  }
  async checkpoint(name:string,value?:Stamp){
    await fs.appendFile(this.file,line([name,value??null]),{flush:true});
    if(value)this.data.set(name,value);else this.data.delete(name);
  }
  async remember(bytes:Buffer,expected:string){
    if(hash(bytes)!==expected)throw new SyncProblem('文件已变化，请重新预览。');
    await atomic(path.join(this.dir,expected+'.base-text'),bytes);
  }
  async previous(name:string){
    const expected=this.data.get(name)?.hash;
    if(!expected)return;
    try{
      const buf=await fs.readFile(path.join(this.dir,expected+'.base-text'));
      if(hash(buf)===expected)return buf.toString('utf8');
    }catch(e){if(!missing(e))throw e}
  }
  async prune(){
    const keep=new Set([...this.data.values()].map(v=>v.hash));
    for(const name of await fs.readdir(this.dir)){
      if(/^[a-f0-9]{64}\.base-text$/.test(name)&&!keep.has(name.slice(0,64)))await fs.unlink(path.join(this.dir,name)).catch(()=>{});
    }
  }
}
