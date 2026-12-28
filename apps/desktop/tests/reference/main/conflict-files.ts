import {randomUUID,createHash} from 'node:crypto';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {parseBaseDocument,evaluateBase} from './bases.ts';
import {baseFileLimit} from '../../../src/shared/bases.ts';
import {parseCanvas} from '../../../src/shared/workbench.ts';
import {attachmentType} from '../../../src/shared/file-management.ts';
import type {Vault} from './vault.ts';
import type {Note} from '../../../src/shared/contracts.ts';

export async function working(v:Vault,file:string):Promise<Note|null>{
  if(/\.base$/i.test(file))return v.readBaseSnapshot(file);
  if(!attachmentType(file))return v.read(file);
  try{
    const target=await v.resolve(file);
    const stat=await fs.stat(target);
    if(!stat.isFile()||stat.size>12*1024*1024)throw Error('附件超出 12 MiB 或不是普通文件，请手动处理。');
    const data=await fs.readFile(target);
    return {text:data.toString('base64'),revision:createHash('sha256').update(data).digest('hex')};
  }catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e}
}
export function validateMerged(file:string,text:string){
  if(/\.base$/i.test(file)){
    const {views}=parseBaseDocument(text);
    for(let i=0;i<views.length;i++){
      const result=evaluateBase(text,[],i);
      if(result.error)throw Error(result.error);
    }
    if(Buffer.byteLength(text)>baseFileLimit)throw Error('数据库过大。');
  }
  if(/\.canvas$/i.test(file))parseCanvas(text);
  if(!attachmentType(file)&&Buffer.byteLength(text)>4*1024*1024)throw Error('文本超过限制。');
}
export async function writeVersion(v:Vault,file:string,text:string,current:Note|null){
  validateMerged(file,text);
  const data=Buffer.from(text,attachmentType(file)?'base64':'utf8');
  const destination=await v.resolve(file,true);
  if(!current)await fs.writeFile(destination,data,{flag:'wx',flush:true});
  else if(current.text!==text){
    const tmp=path.join(path.dirname(destination),'.mynode-'+randomUUID()+'.tmp');
    try{
      await fs.writeFile(tmp,data,{flag:'wx',flush:true});
      if((await working(v,file))?.revision!==current.revision)throw Error('目标已变化，请重新比较。');
      await fs.rename(tmp,destination);
    }finally{await fs.unlink(tmp).catch(()=>{})}
  }
  return {text,revision:createHash('sha256').update(data).digest('hex')};
}
