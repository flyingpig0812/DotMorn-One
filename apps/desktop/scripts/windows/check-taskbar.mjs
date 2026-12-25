import assert from 'node:assert/strict';
import path from 'node:path';
import {readFile, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fixture} from '../save-fixture.mjs';
import {windowsAppId} from '../../src/main/windows-identity.ts';
import {Data, NtExecutable, NtExecutableResource, Resource} from 'resedit';
import {Resvg} from '@resvg/resvg-js';

const exe = path.resolve(process.argv[2]);
const f = await fixture();
try {
  const resources = NtExecutableResource.from(NtExecutable.from(await readFile(exe), {ignoreCert:true}));
  const [group] = Resource.IconGroupEntry.fromEntries(resources.entries);
  const icons = group.getIconItemsFromEntries(resources.entries);
  const sizes = icons.map(i=>i.width || 256).sort((a,b)=>a-b);
  console.log('EXE icon sizes',sizes);
  assert.deepEqual(sizes,[16,20,24,32,40,48,64,128,256]);
  const svg = await readFile('public/dotmorn-one.svg');
  const source = path.join(path.dirname(exe),'resources/app/dist/desktop/dotmorn-one.ico');
  const frames = Data.IconFile.from(await readFile(source)).icons.map(item=>item.data);
  for (const size of sizes) {
    const expected = new Resvg(svg,{fitTo:{mode:'width',value:size}}).render().asPng();
    for (const set of [frames,icons]) {
      const frame = set.find(i=>(i.width || 256)===size);
      assert.ok(frame && Buffer.from(frame.bin).equals(expected),'Wrong icon at '+size);
    }
  }
  const main = await f.launch();
  const app = f.app();
  const dir = path.dirname(exe);
  const nsi = path.join(f.temp,'test.nsi');
  const sample = path.join(f.temp,'sample.exe');
  const link = path.join(f.temp,'DotMorn One.lnk');
  await writeFile(nsi, '\ufeff'+[
    'Unicode true','RequestExecutionLevel user','SilentInstall silent','OutFile "'+sample+'"',
    '!include "LogicLib.nsh"','!define DOTMORN_ONE_ID "'+windowsAppId+'"',
    '!include "'+path.resolve('scripts/windows/taskbar-shortcut.nsh')+'"',
    'Section','StrCpy $INSTDIR "'+dir+'"','SetOutPath "$INSTDIR"',
    '!insertmacro DotMornOneShortcut "'+link+'"','SectionEnd'
  ].join('\r\n'));
  execFileSync(path.resolve('node_modules/@nsis-u/makensis/makensis.exe'),['/V2',nsi],{windowsHide:true});
  execFileSync(sample,[],{windowsHide:true,timeout:10000});
  const original = await app.evaluate(({shell},file)=>shell.readShortcutLink(file),link);
  assert.equal(original.icon,source);
  await app.evaluate(({shell},file)=>{
    const {target}=shell.readShortcutLink(file);
    if (!shell.writeShortcutLink(file,'update',{target,icon:target,iconIndex:0})) throw Error('legacy icon fixture');
  },link);
  execFileSync(sample,[],{windowsHide:true,timeout:10000});
  const info = await app.evaluate(({shell},file)=>shell.readShortcutLink(file),link);
  console.log('Shortcut identity',info.appUserModelId,info.iconIndex);
  assert.equal(info.target,exe);
  assert.equal(info.icon,source);
  assert.equal(info.iconIndex,0);
  assert.equal(info.appUserModelId, windowsAppId);
  const details = await app.evaluate(async ({app,screen,nativeImage},exe)=>{
    const ico = app.getAppPath()+'\\dist\\desktop\\dotmorn-one.ico';
    const image = nativeImage.createFromPath(ico);
    const extracted = await app.getFileIcon(exe,{size:'normal'});
    return {ico,size:image.getSize(),empty:extracted.isEmpty(),displays:screen.getAllDisplays().map(d=>({id:d.id,scale:d.scaleFactor}))};
  },exe);
  console.log('Windows icons and monitors', details.size,details.empty,details.displays);
  assert.ok(details.size.width>0 && !details.empty);
  assert.equal(Data.IconFile.from(await readFile(details.ico)).icons.length,9);
  const popped = app.waitForEvent('window',{timeout:8000});
  await f.menu(f.note('读书笔记'),'移到新窗口');
  const aux=await popped;
  await aux.locator('.aux-group.popped .cm-content').waitFor();
  for (const page of [main,aux]) {
    const handle=await app.browserWindow(page);
    const id = await handle.evaluate(win=>win.id);
    const observed=await app.evaluate(async ({screen,BrowserWindow},id)=>{
      const win=BrowserWindow.fromId(id);
      const wait=()=>new Promise(r=>setTimeout(r,420));
      const displays=screen.getAllDisplays();
      const snapshots=[];
      const icons=[];
      win.hookWindowMessage(0x80,(type,icon)=>icons.push([type[0],icon.some(v=>v!==0)]));
      try {
        win.unmaximize();
        await wait();
        for(const d of [...displays,displays[0]]) {
          const {x,y}=d.workArea;
          win.setBounds({x:x+60,y:y+60,width:920,height:650});
          await wait();
          snapshots.push({expected:d.id,actual:screen.getDisplayMatching(win.getBounds()).id,iconMessages:icons.splice(0)});
        }
        win.minimize();await wait();win.restore();win.show();await wait();
        win.maximize();await wait();win.unmaximize();await wait();
        return {snapshots,visible:win.isVisible() && !win.isMinimized()};
      } finally {win.unhookWindowMessage(0x80);}
    },id);
    console.log(page===main?'main':'child',JSON.stringify(observed));
    assert.ok(observed.visible);
    for(const [i,step] of observed.snapshots.entries()){
      assert.equal(step.actual,step.expected);
      if(i && observed.snapshots[i-1].actual !== step.actual) {
        // WM_SETICON must carry both a small and a large non-null HICON.
        for (const type of [0,1]) assert.ok(step.iconMessages.some(([kind,valid]) => kind === type && valid),
          'Missing WM_SETICON type '+type+' on destination display');
      }
    }
    await handle.dispose();
  }
  await aux.getByTitle('移回主窗口').click();
  console.log('Completed isolated taskbar checks');
} finally {await f.finish();}
