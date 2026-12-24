import type {Mode} from './background.ts';
export type Preferences={persistent:boolean;automatic:boolean;mode:Mode;dependencies:boolean;build:boolean;custom:string[]};
export const defaults:Preferences={persistent:true,automatic:true,mode:'均衡',dependencies:true,build:false,custom:[]};
export function preferences(input:unknown):Preferences {
  const p=input as Partial<Preferences>|null;
  const custom=p?.custom??[];
  if(!Array.isArray(custom)||custom.length>100||custom.some(s=>typeof s!=='string'||s.length>256||!s.trim()||
    /[:\\\x00-\x1f]/.test(s)||s.split('/').some((part:string)=>!part||part==='..'||part==='.'||(part.includes('**')&&part!=='**'))))
    throw Error('排除规则需要使用相对目录和正斜杠，支持 * 和独立的 ** 路径段。');
  return {persistent:p?.persistent!==false,automatic:p?.automatic!==false,
    mode:p?.mode==='节能'||p?.mode==='高性能'?p.mode:'均衡',dependencies:p?.dependencies!==false,
    build:p?.build===true,custom:[...new Set(custom.map(s=>s.trim()))]};
}
function segment(pattern:string,value:string){
  let i=0,j=0,star=-1,next=0;
  while(j<value.length){
    if(pattern[i]==='*'){star=i++;next=j}
    else if(pattern[i]===value[j]){i++;j++}
    else if(star>=0){i=star+1;j=++next}
    else return false;
  }
  while(pattern[i]==='*')i++;
  return i===pattern.length;
}
function matches(pattern:string[],parts:string[]){
  if(pattern.length===1)return parts.some(p=>segment(pattern[0],p));
  let i=0,j=0,star=-1,next=0;
  while(j<parts.length){
    if(i===pattern.length)return true;
    if(pattern[i]==='**'){star=i++;next=j}
    else if(segment(pattern[i],parts[j])){i++;j++}
    else if(star>=0){i=star+1;j=++next}
    else return false;
  }
  return pattern.slice(i).every(x=>x==='**');
}
export function exclusions(p:Preferences,managed=''){
  const rules=p.custom.map(s=>s.toLowerCase().split('/'));
  const reserved=managed.toLowerCase();
  const skip=new Set([...(p.dependencies?['node_modules','__pycache__']:[]),
    ...(p.build?['bin','obj','dist','build','release','target','vendor','packages','coverage','logs','temp']:[])]);
  return (relative:string,file=false)=>{
    const key=relative.toLowerCase();
    if(reserved&&(key===reserved||key.startsWith(reserved+'/')))return true;
    const parts=key.split('/');
    if(file)parts.pop();
    return parts.some(s=>s.startsWith('.')||skip.has(s))||rules.some(rule=>matches(rule,parts));
  };
}
