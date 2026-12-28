// The Electron fallback owns the compatibility fixture, only developers regenerate it.
import {readFile,writeFile} from 'node:fs/promises';
import {tools} from '../tests/reference/mcp/tools.ts';
import {z} from 'zod';
import assert from 'node:assert/strict';
const dest=new URL('../../../crates/dotmorn-core/src/mcp/tools.json',import.meta.url);
const rows=Object.entries(tools).map(([name,{description,input,right}])=>({
  name,right,description,inputSchema:z.toJSONSchema(input,{target:'draft-7'}),
  annotations:{readOnlyHint:['notes','tasks'].includes(right),destructiveHint:['edit','move','trash','modify','remove'].includes(right),openWorldHint:false}
}));
assert.equal(rows.length,30);
if(process.argv.includes('--record'))await writeFile(dest,JSON.stringify(rows,null,2)+'\n');
else assert.deepEqual(JSON.parse(await readFile(dest,'utf8')),rows);
console.log('MCP schema parity',rows.length);
