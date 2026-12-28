// Exercise an actual WebView2 controller in a disposable profile. A request
// to reduce cache usage must never turn into a suspension or lose an edit.
import {native} from './native-harness.mjs';
import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const file='内存观察.md';
await native(async({p,invoke,root})=>{
  const level=()=>invoke('tray:memory');
  const initial=await level();
  if(initial===null){
    console.log('SKIP: WebView2 runtime has no memory target API');
    return;
  }
  await p.locator('[data-item="'+file+'"]').first().click();
  await p.locator('.primary-group .cm-content').first().click();
  await p.keyboard.press('Control+End');
  const append=async(text)=>{
    await p.keyboard.insertText(text);
    await p.keyboard.press('Control+s');
    for(let i=0;i<50;i++){
      const content=await readFile(path.join(root,file),'utf8');
      if(content.includes(text))return;
      await wait(100);
    }
    assert.fail('Missing edit after save: '+text);
  };
  await append(' 写入');
  assert.equal(await level(),false);
  // No synthetic input during the real 30-second inactivity interval.
  await wait(31_000);
  for(let i=0;i<40&&!(await level());i++)await wait(100);
  assert.equal(await level(),true,'expected a low memory target while idle');
  await append(' 继续');
  for(let i=0;i<30&&await level();i++)await wait(100);
  assert.equal(await level(),false,'expected a normal memory target after input');
  assert.ok((await readFile(path.join(root,file),'utf8')).includes('写入 继续'));
  console.log('PASS: WebView2 idle, input and saved edits on both sides of the transition');
},async({profile,root})=>{
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await writeFile(path.join(root,file),'# 指标\n\n工作区');
});
