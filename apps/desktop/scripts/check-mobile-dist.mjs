// Detect a desktop entry accidentally becoming reachable from the phone.
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const out='dist-mobile';
const graph=JSON.parse(readFileSync(join(out,'.vite','manifest.json'),'utf8'));
const names=Object.keys(graph);
assert.ok(Object.values(graph).some(row=>row.name==='Mobile')&&names.includes('src/mobile/PhoneEditor.tsx'));
assert.ok(names.includes('docs/licenses/THIRD-PARTY-NOTICES.txt?raw')||
  names.some(n=>n.includes('THIRD-PARTY-NOTICES')), 'Missing third-party notices');
for(const file of names){
  assert.doesNotMatch(file,/(?:renderer\/(?:App|EditorEntry|PdfView|Diagram|TrayMenu)\.tsx|tauri-documents|mermaid|pdfjs|katex)/i);
}
const bytes=readdirSync(out,{recursive:true}).reduce((total,file)=>{
  const info=statSync(join(out,file));
  return total+(info.isFile()?info.size:0);
},0);
console.log('Mobile-only web assets verified:',bytes,'bytes,',names.length,'chunks and assets');
