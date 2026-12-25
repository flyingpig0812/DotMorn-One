import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const inventory = JSON.parse(execFileSync(process.execPath,['scripts/release-inventory.mjs'],{encoding:'utf8'}));
const load = async path => (await readFile(path,'utf8')).replaceAll('\r\n','\n');
const entries = ['DotMorn One '+inventory.version+'\nWindows x64 dependency inventory including optional packages. See also LICENSE, LICENSES.chromium.html and resources/app/dist/desktop/Node-LICENSE.txt.'];
for (const item of inventory.dependencies) {
  if (!item.installed || item.role.includes('开发')) continue;
  const {name,version,license,source,override} = item;
  if (license==='待核对' || (!source && !override)) throw Error('Missing license: '+name+'@'+version);
  let body;
  if (source) body=await load(source);
  else {
    body=await load('../../docs/licenses/upstream/'+override.file);
    if (override.license!==license || createHash('sha256').update(body).digest('hex')!==override.sha256)
      throw Error('Review upstream license: '+name);
  }
  if (!body.trim()) throw Error('Empty license: '+name);
  entries.push(name+' '+version+' · '+license+'\n'+item.registry+'\n'+(source?'':override.source+'\n')+'\n'+body.trim());
}
entries.push('NSIS · @nsis-u/makensis\n'+(await load('node_modules/@nsis-u/makensis/COPYING')).trim());
const output=entries.join('\n\n-----\n\n').replace(/[ \t]+$/gm,'')+'\n';
const tracked='../../docs/licenses/THIRD-PARTY-NOTICES.txt';
if (process.argv[2]==='--update') await writeFile(tracked,output);
else {
  if (await load(tracked)!==output) throw Error('Notices changed. Review and run node scripts/check-licenses.mjs --update on Windows x64.');
  if (process.argv[2]) await writeFile(process.argv[2],output);
}
console.log('Verified notices:',entries.length-1);
