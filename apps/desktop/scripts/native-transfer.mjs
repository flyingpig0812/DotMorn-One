import {native} from './native-harness.mjs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const scope='长笔记.md',paper={size:'A4',margin:16,wrap:true,pages:true};
await native(async({p,root,profile,temp,invoke})=>{
  await p.locator('[data-item="长笔记.md"]').waitFor();
  // A change takes effect on restart only. Printing before that restart must
  // keep using the browser environment of the existing main window.
  const settings=await invoke('tray:get');
  await invoke('tray:set',{...settings,lowMemory:!settings.lowMemory});
  const plan=async format=>{
    const params={scope,paper,format};
    const request=extra=>invoke('work:transfer',root,{...params,...extra});
    const result=await request();
    const include=result.rows.filter(r=>!r.skip).map(r=>r.path);
    assert.ok(result.token&&include.length>0);
    return {result,run:()=>request({token:result.token,include})};
  };
  for (const format of ['html','markdown','pdf','import']){
    const {result,run}=await plan(format);
    if(result.html)assert.ok(result.html.includes('Hello world')&&!result.html.includes('<script>'));
    const delivered=await run();
    assert.deepEqual(delivered.failed,[]);
    const dir=path.join(format==='import'?root:path.join(temp,'exports'),delivered.name);
    const data=await readFile(path.join(dir,delivered.ok[0]));
    if(format==='pdf'){
      assert.equal(data.subarray(0,5).toString(),'%PDF-');
      const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
      const doc=await getDocument({data:new Uint8Array(data),useSystemFonts:true}).promise;
      assert.ok(doc.numPages>1);
      const first=await doc.getPage(1);
      const text=(await first.getTextContent()).items.map(i=>i.str).join('');
      assert.ok(text.includes('Hello world'));assert.ok(!text.includes('dt-print.localhost'));
      console.log('PDF verified',doc.numPages,'pages',data.length,'bytes');await doc.destroy();
    }else assert.ok(data.toString().includes(format==='import'?'导入内容':'Hello world'));
    await assert.rejects(run());
  }
  const {run}=await plan('markdown');
  await writeFile(path.join(root,scope),'预检后修改');
  await assert.rejects(run());
},async({root,profile,temp})=>{
  await writeFile(path.join(root,scope),'# Hello world\n\n'+'- [ ] 中文内容 0123456789\n'.repeat(190));
  await writeFile(path.join(profile,'workspace.json'),JSON.stringify({root}));
  await mkdir(path.join(temp,'exports'));await mkdir(path.join(temp,'imports'));
  await writeFile(path.join(temp,'imports','note.md'),'导入内容');
});
console.log('PASS: import, export, HTML, WebView2 PDF, source change and one-shot tokens');
