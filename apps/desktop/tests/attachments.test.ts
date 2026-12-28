import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {crc32} from 'node:zlib';
import {Vault} from './reference/main/vault.ts';
import {startBatch,chunk,finishBatch,discard} from './reference/main/attachment-import.ts';
import {attachmentPreview,serveMedia,archive} from './reference/main/attachment-preview.ts';
import {defaults,errors,MiB,group,restricted} from '../src/shared/attachment-formats.ts';
import {scope} from './reference/main/sync/policy.ts';
import {defaults as sync} from '../src/shared/sync.ts';
import {planTransfer,deliver} from './reference/main/transfer.ts';
import {printDefaults} from '../src/shared/transfer.ts';
async function fixture(t:test.TestContext){
 const tmp=await fs.mkdtemp(path.join(tmpdir(),'dt-asset-')),root=path.join(tmp,'库'),out=path.join(tmp,'导出');
 t.after(()=>fs.rm(tmp,{recursive:true,force:true}));
 await fs.mkdir(root);await fs.mkdir(out);await fs.writeFile(path.join(root,'a.md'),'');
 return {v:await Vault.open(root),root,out};
}
test('附件分类、旧同步范围及批量校验',()=>{
 assert.equal(group('新表.XLSX'),'sheet');assert.equal(group('a.7z'),'archive');
 assert.equal(group('x.md'),undefined);assert.equal(group('x.exe'),undefined);
 assert.ok(restricted('x.cmd')&&restricted('x.html')&&restricted('x.xlsm'));
 assert.equal(scope(sync)('a.docx'),false);assert.ok(scope({...sync,extendedAssets:true})('a.docx'));
 assert.equal(scope({...sync,extendedAssets:true})('a.ps1'),false);
 assert.equal(errors([{name:'a.exe',size:2},{name:'b.png',size:101*MiB}],defaults).length,2);
});
test('附件导入、文件名编码、复用、重名、取消与回滚',async t=>{
 const {v,root}=await fixture(t),item={name:'测试 (1)#.csv',size:2},o={...defaults,folder:'资料/附件'};
 const add=async(value:string)=>{const id=await startBatch(v,'a.md',[item],'Assets',o);await chunk(v,id,0,Buffer.from(value));return finishBatch(v,id,async()=>true)};
 const first=await add('aa');assert.match(first[0].path,/%281%29%23/);assert.deepEqual(await add('aa'),first);
 assert.notDeepEqual(await add('bb'),first);
 const id=await startBatch(v,'a.md',[item],'Assets',o);await discard(id);
 await assert.rejects(chunk(v,id,0,Buffer.from('aa')));
 const bad=await startBatch(v,'a.md',[{name:'bad.csv',size:2},item],'Assets',o);
 await chunk(v,bad,0,Buffer.from('aa'));await assert.rejects(finishBatch(v,bad,async()=>false));
 assert.equal((await fs.readdir(path.join(root,o.folder))).length,2);
 await assert.rejects(startBatch(v,'a.md',[item],'Assets',{...o,folder:'../oops'}));
});
test('超过原 24 MiB 限制的附件导入、范围读取、导出及校验',async t=>{
 const {v,root,out}=await fixture(t);
 const id=await startBatch(v,'a.md',[{name:'demo.mp4',size:25*MiB}],'Assets',defaults);
 for(let i=0;i<25;i++)await chunk(v,id,0,Buffer.alloc(MiB,i));
 const [item]=await finishBatch(v,id,async()=>true);
 const d=await attachmentPreview(v,item.path);
 const media=await serveMedia(new Request(d.url!,{headers:{range:'bytes=1048575-1048577'}}),v);
 assert.equal(media.status,206);assert.deepEqual([...new Uint8Array(await media.arrayBuffer())],[0,1,1]);
 assert.equal((await serveMedia(new Request(d.url!,{headers:{range:'bytes=99999999-'}}),v)).status,416);
 await fs.writeFile(path.join(root,'a.md'),'[视频]('+item.path+')');
 const plan=await planTransfer(v,{paper:printDefaults,scope:'',format:'markdown'});
 assert.equal(plan.rows.find(r=>r.path===item.path)?.size,25*MiB);
 await deliver(plan,plan.rows.map(r=>r.path),out);
 assert.equal((await fs.stat(path.join(out,(await fs.readdir(out))[0],item.path))).size,25*MiB);
});
test('受限 SVG 和损坏的 ZIP 文件',async t=>{
 const {v,root}=await fixture(t);
 await fs.writeFile(path.join(root,'x.svg'),'<svg><script>alert(1)</script></svg>');
 assert.equal(await v.image('a.md','x.svg'),null);
 assert.throws(()=>archive(Buffer.alloc(2),'docx'));
 const name=Buffer.from('word/document.xml'),data=Buffer.from('<w:document/>'),h=Buffer.alloc(30),c=Buffer.alloc(46),end=Buffer.alloc(22);
 h.writeUInt32LE(0x04034b50);h.writeUInt16LE(name.length,26);
 c.writeUInt32LE(0x02014b50);c.writeUInt32LE(crc32(data),16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(name.length,28);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,10);end.writeUInt32LE(30+name.length+data.length,16);
 const zip=Buffer.concat([h,name,data,c,name,end]);
 assert.deepEqual(Buffer.from(archive(zip,'docx').parts[name.toString()]),data);
 zip[h.length+name.length]^=1;assert.throws(()=>archive(zip,'docx'));
});
