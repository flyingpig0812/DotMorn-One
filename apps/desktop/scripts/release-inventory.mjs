// 仅在项目内读取包清单和实际文件名。输出用于逐项复核，不能替代授权检查。
import {readFile,readdir} from 'node:fs/promises';
const lock=JSON.parse(await readFile('package-lock.json','utf8'));
const packages=lock.packages;
const root=packages[''];
const overrides=JSON.parse(await readFile('../../docs/licenses/license-overrides.json','utf8'));
const dependencies=[];
const licenses={};
for(const [location,item] of Object.entries(packages)){
  if(!location)continue;
  const name=location.split('node_modules/').at(-1);
  const files=await readdir(location).catch(e=>{if(e.code==='ENOENT')return [];throw e});
  const source=(files.find(n=>/^licen[cs]e(\.|$)/i.test(n))??files.find(n=>/^licen[cs]e-mit(\.|$)/i.test(n))??null);
  const role=root.dependencies[name]?'直接运行依赖':root.devDependencies[name]?'直接开发依赖':item.dev?'开发链依赖':'传递依赖';
  const license=item.license??'待核对';
  licenses[license]=(licenses[license]??0)+1;
  dependencies.push({name,version:item.version,role,license,optional:!!item.optional,installed:!!files.length,
    override:overrides[name+'@'+item.version],
    source:source?location+'/'+source:null,registry:'https://www.npmjs.com/package/'+name+'/v/'+item.version});
}
console.log(JSON.stringify({product:'DotMorn One',version:root.version,licenses,dependencies},null,2));
