import {openStore,apply,report} from '../tests/reference/main/statistics/store.ts';
import {changeFor} from '../tests/reference/main/statistics/journal.ts';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir=mkdtempSync(path.join(os.tmpdir(),'stats-benchmark-'));
const db=openStore(dir);
try{
 const files=[];
 const today='2026-12-24';
 const request={today,start:'2026-01-01',end:today,day:'',project:'',source:'',repeat:''};
 for(let i=0;i<100;i++){
   const file=i+'.md';
   const c=changeFor(file,'','',new Date(2026,11,24));
   c.before=Array.from({length:1000},(_,j)=>({text:'task '+j,completed:false,repeat:false,project:'p'+j%17,priority:null,offset:j*20,dueDate:null}));
   c.after=c.before.map(t=>({...t,completed:true}));
   apply(db,c);files.push({file,inbox:false,tasks:c.after});
   if(i===9||i===99){
     const start=performance.now();
     const r=report(db,{request,files,warning:false});
     assert.equal(r.days[0].count,files.length*1000);
     console.log(r.days[0].count,Math.round(performance.now()-start),'ms');
   }
 }
}finally{db.close();rmSync(dir,{recursive:true})}
