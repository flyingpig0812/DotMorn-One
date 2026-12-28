import {fixture} from './save-fixture.mjs';
import {writeFile} from 'node:fs/promises';
import {showcase,verifyMarkdown} from './markdown-parity.mjs';
const f=await fixture();
try{
  await writeFile(f.file('查询优化'),await showcase());
  await verifyMarkdown(f,await f.launch());
}finally{await f.finish()}
