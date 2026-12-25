import {fixture,until} from './save-fixture.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {crc32,deflateRawSync} from 'node:zlib';
function pack(items){
 const blocks=[],directory=[];let pos=0;
 for(const [p,v] of Object.entries(items)){
 const name=Buffer.from(p),b=Buffer.from(v),d=deflateRawSync(b),h=Buffer.alloc(30),c=Buffer.alloc(46);
 h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(8,8);h.writeUInt32LE(crc32(b),14);h.writeUInt32LE(d.length,18);h.writeUInt32LE(b.length,22);h.writeUInt16LE(name.length,26);
 c.writeUInt32LE(0x02014b50);h.copy(c,6,4,30);c.writeUInt32LE(pos,42);
 blocks.push(h,name,d);directory.push(c,name);pos+=30+name.length+d.length;
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(directory.length/2,8);end.writeUInt16LE(directory.length/2,10);end.writeUInt32LE(Buffer.concat(directory).length,12);end.writeUInt32LE(pos,16);
 return Buffer.concat([...blocks,...directory,end]);
}
const f=await fixture();
try{
 await writeFile(path.join(f.root,'test.docx'),pack({'word/document.xml':'<w:document xmlns:w="urn:w"><w:body><w:p><w:r><w:t>合同样例</w:t></w:r></w:p></w:body></w:document>'}));
 await writeFile(path.join(f.root,'test.xlsx'),pack({'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1"><v>765432</v></c></row></sheetData></worksheet>'}));
 await writeFile(path.join(f.root,'test.zip'),pack({'hello.txt':'hello'}));
 await writeFile(path.join(f.root,'test.js'),'let x=1;');
 const page=await f.launch();
 await f.button('显示附件').click();
 await f.settings();const modal=page.getByRole('dialog',{name:'设置'});
 await f.button('附件管理',modal).click();
 await f.button('单个附件上限').click();await page.getByRole('option',{name:'200 MiB'}).click();
 await f.button('保存设置').click();await modal.waitFor({state:'hidden'});
 await f.note('查询优化').click();
 const editor=page.locator('.primary-group .cm-content');await editor.click();
 await editor.evaluate(el=>{
 const d=new DataTransfer();
 d.items.add(new File(['名称,价格\n茶,22'],'中文 表格.csv',{type:'text/csv'}));
 el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:d}));
 });
 await until(async()=> (await editor.innerText()).includes('.csv'),'粘贴表格');
 await page.keyboard.press('Control+s');
 assert.equal(await readFile(path.join(f.root,'Assets','中文 表格.csv'),'utf8'),'名称,价格\n茶,22');
 await f.button('分栏').click();await page.locator('.att-card').first().click();
 await page.locator('.att-grid td',{hasText:'茶'}).waitFor();
 await f.button('源码',page.locator('.att-view')).click();await page.locator('.att-code .cm-content').waitFor();
 await f.button('附件管理').first().click();await f.button('网格').click();await page.locator('.att-tiles').waitFor();
 for(const [name,selector,value] of [['test.docx','article','合同样例'],['test.xlsx','td','765432'],['test.zip','pre','hello.txt'],['test.js','.cm-content','let x']]){
 await page.getByRole('navigation',{name:'笔记',exact:true}).getByText(name,{exact:true}).click();
 await page.locator('.att-view '+selector,{hasText:value}).first().waitFor();
 }
 assert.equal(await page.locator('.att-view').getByText('外部打开').count(),0);
 console.log('DOCX、XLSX、ZIP、JS 只读预览通过');
 await f.stop();await f.launch();await f.settings();await f.button('附件管理',f.app().windows()[0].getByRole('dialog',{name:'设置'})).click();
 assert.match(await f.button('单个附件上限').innerText(),/200/);
 console.log('附件设置持久化、粘贴、预览表格、源码、网格通过');
}finally{await f.finish()}
