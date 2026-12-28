import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {defaults,preferences,exclusions,type Preferences} from '../../../src/shared/scan-rules.ts';
import {cachePath} from './index-cache.ts';
export function managed(root:string,profile:string){
  const rel=path.relative(root,profile);
  return rel&&!rel.startsWith('..')&&!path.isAbsolute(rel)?rel.split(path.sep).join('/'):'';
}
function file(profile:string,root:string){
  return path.join(profile,'scan-settings',path.basename(path.dirname(cachePath(profile,root)))+'.json');
}
export async function loadPrefs(profile:string,root:string){
  try{return preferences(JSON.parse(await fs.readFile(file(profile,root),'utf8')))}
  catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return defaults;throw Error('无法读取扫描偏好，请检查本地配置。')}
}
export async function storePrefs(profile:string,root:string,value:Preferences){
  const name=file(profile,root),temp=name+'.'+randomUUID();
  await fs.mkdir(path.dirname(name),{recursive:true});
  await fs.writeFile(temp,JSON.stringify(preferences(value)),{flag:'wx'});
  await fs.rename(temp,name);
}
export function applyRules(profile:string,target:{root:string;exclude?:(path:string,file?:boolean)=>boolean},prefs:Preferences){
  target.exclude=exclusions(prefs,managed(target.root,profile));
}
