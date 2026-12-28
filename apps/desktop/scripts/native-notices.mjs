// Package the licenses for the selected target, sorted and deduplicated.
// Uses Cargo's resolved paths. No host paths are included in the output.
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
export function notices(env,target){
  const exec=(cmd,args)=>execFileSync(cmd,args,{cwd,env,encoding:'utf8',maxBuffer:120*1024*1024});
  const triple=target||exec('rustc',['-vV']).match(/^host: (\S+)/m)[1];
  const meta=JSON.parse(exec('cargo',['metadata','--locked','--format-version=1','--filter-platform',triple]));
  const deps=new Map(meta.resolve.nodes.map(n=>[n.id,n.deps.filter(d=>d.dep_kinds.some(k=>k.kind===null)).map(d=>d.pkg)]));
  const selected=new Set();
  const visit=id=>{if(!selected.has(id)){selected.add(id);for(const d of deps.get(id)||[])visit(d)}};
  const mobile=triple.includes('android')||triple.includes('apple-ios');
  const roots=mobile?['dotmorn-one']:['dotmorn-one','dotmorn-mcp'];
  for(const p of meta.packages)if(roots.includes(p.name))visit(p.id);
  const entries=meta.packages.filter(p=>p.source&&selected.has(p.id)).sort((a,b)=>(a.name+' '+a.version).localeCompare(b.name+' '+b.version,'en'));
  const texts=new Map(),index=[];
  for(const p of entries){
    const root=dirname(p.manifest_path);
    const ids=[];
    const files=readdirSync(root).filter(f=>/^(?:licen[cs]e|copying|notice|unlicense)(?:[._-]|$)/i.test(f));
    if(p.license_file)files.push(p.license_file);
    for(const n of new Set(files)){
      const file=resolve(root,n);
      if(!statSync(file).isFile())continue;
      const text=readFileSync(file,'utf8').replaceAll('\r\n','\n').trim();
      if(!text||text.includes('\0'))continue;
      if(!texts.has(text))texts.set(text,texts.size+1);
      ids.push(texts.get(text));
    }
    if(!p.license&&!ids.length)throw Error('Missing license for '+p.name+' '+p.version);
    index.push(p.name+' '+p.version+' · '+(p.license||'see license')+' · https://crates.io/crates/'+p.name+'/'+p.version+' '+[...new Set(ids)].map(i=>'['+i+']').join(' '));
  }
  if(!index.length)throw Error('Empty Rust dependency graph');
  const output=resolve(cwd,mobile?'build/native-notices-'+triple+'.txt':'build/native-notices.txt');
  mkdirSync(dirname(output),{recursive:true});
  const body=['DotMorn One / Rust libraries / '+triple,index.join('\n'),...[...texts].map(([t,i])=>'['+i+']\n'+t)].join('\n\n')+'\n';
  writeFileSync(output,body);
  console.log('Rust libraries:',index.length,'license texts:',texts.size);
  return output;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))notices(process.env,process.argv[2]);
