import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cp, mkdir, rename, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

const require = createRequire(import.meta.url);
const { version, name, productName, description, main } = require('../../package.json');
if (process.platform !== 'win32') throw new Error('此脚本在 Windows 上打包本机架构。');
const electron = require('electron');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = path.resolve('release', `${productName}-${version}-win-${process.arch}-${stamp}`);
const appDir = path.join(target, 'resources', 'app');

await mkdir(path.dirname(target), { recursive: true });
await cp(path.dirname(electron), target, { recursive: true, force: false, errorOnExist: true });
const binary = path.join(target, productName + '.exe');
await rename(path.join(target, path.basename(electron)), binary);
// 只修改此次打包生成的副本。图标的各个尺寸均由同一份矢量源生成。
const logo = await readFile('public/dottask.svg');
const icons = [16, 20, 24, 32, 40, 48, 64, 128, 256].map(size => {
  const png = new Resvg(logo,{fitTo:{mode:'width',value:size}}).render().asPng();
  return Data.RawIconItem.from(png, size, size, 32);
});
const exe = NtExecutable.from(await readFile(binary), { ignoreCert: true });
const resources = NtExecutableResource.from(exe);
const groups = Resource.IconGroupEntry.fromEntries(resources.entries);
const versions = Resource.VersionInfo.fromEntries(resources.entries);
if (!groups.length || !versions.length) throw Error('缺少 Windows 图标或版本资源。');
for (const group of groups) {
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
}
for (const info of versions) {
  for (const translation of info.getAllLanguagesForStringValues()) {
    info.setFileVersion(version + '.0', translation.lang);
    info.setProductVersion(version + '.0', translation.lang);
    info.setStringValues(translation, { ProductName:productName, InternalName:productName,
      CompanyName:productName, OriginalFilename:productName+'.exe', FileDescription:productName+' · '+description });
  }
  info.outputToResourceEntries(resources.entries);
}
resources.outputResource(exe);
await writeFile(binary, Buffer.from(exe.generate()));
await mkdir(appDir, { recursive: true });
await cp('../../LICENSE', path.join(target, 'LICENSE-DotTask.txt'));
await cp('dist', path.join(appDir, 'dist'), { recursive: true });
await writeFile(path.join(appDir, 'package.json'), JSON.stringify({ name, productName, version, description, main }));
const inventory=JSON.parse(execFileSync(process.execPath,['scripts/release-inventory.mjs'],{encoding:'utf8'}));
const notices=[];
for(const item of inventory.dependencies){
  if(!item.installed||item.role.includes('开发'))continue;
  const title=item.name+' '+item.version+' · '+item.license;
  const body=item.source?await readFile(item.source,'utf8'):'No separate license file found. See the package source.';
  notices.push(title+'\n'+item.registry+'\n\n'+body.trim());
}
await writeFile(path.join(target,'THIRD-PARTY-NOTICES.txt'),
  'DotTask '+version+'\nDependency inventory. Electron and Chromium notices are distributed separately.\n\n'+notices.join('\n\n-----\n\n'));
await writeFile(path.join(target,'RELEASE.txt'),'DotTask '+version+' Windows x64\n'+
 '请先完整解压，再运行 DotTask.exe。配置保存在本机用户数据目录，笔记保存在自行选择的库。\n'+
 '本版本未签名，仅作本地候选。更新前请保存并退出，另存旧程序、配置与笔记副本。\n'+
 '详情见设置中的关于与更新。第三方许可见 THIRD-PARTY-NOTICES.txt、LICENSE 与 LICENSES.chromium.html。\n');
console.log(target);
if (process.argv.includes('--portable')) {
  const {buildPortable} = await import('./portable.mjs');
  await buildPortable({target, productName, version, icons});
}
