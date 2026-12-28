import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {lstatSync} from 'node:fs';
import type {Change,Fact} from './journal.ts';
import type {Report,Request,Entry} from '../../../../src/shared/statistics.ts';
import {isTaskDate} from '../../../../src/shared/task-recurrence.ts';

type Identity=Fact & {id:string};
type Snapshot={file:string;inbox:boolean;tasks:Fact[]};
export type Input={request:Request;files:Snapshot[];warning:boolean};

export function openStore(dir:string){
  const file=path.join(dir,'statistics.sqlite');
  for(const suffix of ['','-shm','-wal','-journal']){
    const info=lstatSync(file+suffix,{throwIfNoEntry:false});
    if(info&&(!info.isFile()||info.nlink!==1))throw Error('统计文件位置无效');
  }
  const db=new DatabaseSync(file,{allowExtension:false});
  try{
    db.exec('PRAGMA busy_timeout=4000');
    const version=db.prepare('PRAGMA user_version').get()?.user_version;
    if(version!==0&&version!==1)throw Error('统计数据版本不兼容');
    if(version===0&&db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get())throw Error('无法识别统计文件');
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
    if(!version)db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY);
      INSERT OR IGNORE INTO migrations VALUES(1);
      CREATE TABLE IF NOT EXISTS applied(id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS identities(file TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,task TEXT NOT NULL,day TEXT NOT NULL,at INTEGER NOT NULL,
        zone INTEGER,title TEXT,project TEXT,due TEXT,priority TEXT,inbox INTEGER,repeat INTEGER,
        revoked INTEGER,origin TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS active_task ON events(task) WHERE revoked IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS imported ON events(origin) WHERE origin IS NOT NULL;
      CREATE INDEX IF NOT EXISTS by_day ON events(day) WHERE revoked IS NULL;
      CREATE TABLE IF NOT EXISTS reversals(id TEXT PRIMARY KEY,event TEXT,at INTEGER);
      CREATE VIEW IF NOT EXISTS daily AS SELECT day,COUNT(*) AS count FROM events WHERE revoked IS NULL GROUP BY day;
      PRAGMA user_version=1; COMMIT;`);
    return db;
  }catch(e){db.close();throw e}
}

function identities(db:DatabaseSync,file:string):Identity[]{
  return JSON.parse(String(db.prepare('SELECT data FROM identities WHERE file=?').get(file)?.data??'[]'));
}
// Match exact task content first, including duplicate ordinals. Position alone is never used across different files.
function align(before:Identity[],after:Fact[]){
  const used=new Set<string>(),out:(Identity|undefined)[]=after.map(()=>undefined);
  function match(key:(x:Fact)=>string|undefined){
    const groups=new Map<string,Identity[]>();
    for(const t of before){
      const k=key(t);if(!k||used.has(t.id))continue;
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k)!.push(t);
    }
    after.forEach((t,i)=>{
      const k=key(t);if(out[i]||!k)return;
      const m=groups.get(k)?.shift();if(m){used.add(m.id);out[i]=m}
    });
  }
  match(t=>t.externalId);
  match(t=>JSON.stringify([t.offset,t.text,t.project]));
  match(t=>JSON.stringify([t.text,t.project,t.dueDate,t.completed]));
  match(t=>t.text);
  if(before.length===after.length)match(t=>String(t.offset));
  return out;
}

function reconcile(db:DatabaseSync,s:Snapshot,now:number,day:string,zone:number,prior?:Fact[],importOnly=false){
  const saved=identities(db,s.file);
  let baseline=saved;
  if(prior){
    const matched=align(saved,prior);
    baseline=prior.map((t,i)=>({...t,id:matched[i]?.id??randomUUID()}));
  }
  const matched=align(baseline,s.tasks);
  const insert=db.prepare('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?,?,?,?,?,?,NULL,?)');
  const undo=db.prepare('UPDATE events SET revoked=? WHERE task=? AND revoked IS NULL RETURNING id');
  const state=s.tasks.map((t,i)=>{
    const old=matched[i],id=old?.id??randomUUID();
    if(!importOnly&&!t.completed&&old?.completed){
      const row=undo.get(now,id);
      if(row)db.prepare('INSERT INTO reversals VALUES(?,?,?)').run(randomUUID(),row.id,now);
    }
    // A previously checked box with no timestamp is not evidence of a completion today.
    const changed=prior&&old&&!old.completed;
    const dated=t.completedDate&&isTaskDate(t.completedDate)&&t.completedDate<=day?t.completedDate:undefined;
    if(t.completed&&(changed||dated)){
      const imported=!changed&&dated;
      const origin=imported?JSON.stringify([t.externalId||id,dated]):null;
      insert.run(randomUUID(),id,imported||day,imported?0:now,zone,t.text,t.project??'',t.dueDate,t.priority,+s.inbox,+t.repeat,origin);
    }
    return importOnly&&old?old:{...t,id};
  });
  const data=JSON.stringify(state);
  if(data!==JSON.stringify(saved))db.prepare('INSERT OR REPLACE INTO identities VALUES(?,?)').run(s.file,data);
  return state;
}
export function apply(db:DatabaseSync,c:Change){
  db.exec('BEGIN IMMEDIATE');
  try{
    if(db.prepare('INSERT OR IGNORE INTO applied VALUES(?)').run(c.id).changes){
      if(c.to){
        const rows=db.prepare("SELECT file FROM identities WHERE file=? OR instr(file,?||'/')=1").all(c.file,c.file);
        for(const row of rows)db.prepare('UPDATE OR REPLACE identities SET file=? WHERE file=?').run(c.to+String(row.file).slice(c.file.length),row.file);
      }else reconcile(db,{file:c.file,inbox:c.inbox,tasks:c.after},c.time,c.day,c.zone,c.before);
    }
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
}

export function report(db:DatabaseSync,{request:r,files,warning}:Input):Report{
  if(![r.start,r.end,r.today,r.day||r.today].every(d=>typeof d==='string'&&isTaskDate(d)))throw Error('无效统计日期');
  const ids=new Map<string,{path:string;offset:number;current:string}>();
  const active=new Set(db.prepare('SELECT task FROM events WHERE revoked IS NULL').all().map(x=>String(x.task)));
  let missing=0,overdue=0;
  const projects=new Set<string>();
  db.exec('BEGIN IMMEDIATE');
  try{
    for(const s of files){
      // Only reconcile missing explicit dates here. A stale UI snapshot must never revoke a saved completion.
      const saved=identities(db,s.file);
      const matched=align(saved,s.tasks);
      const explicit=s.tasks.some((t,i)=>t.completed&&t.completedDate&&!matched[i]);
      const links=explicit?reconcile(db,s,Date.now(),r.today,0,s.tasks,true):matched;
      for(const [i,t] of s.tasks.entries()){
        const link=links[i];
        if(t.project)projects.add(t.project);
        if(link&&t.completed)ids.set(link.id,{path:s.file,offset:t.offset,current:t.text});
        if(r.source&&r.source!==(s.inbox?'inbox':'note')||r.repeat&&r.repeat!==(t.repeat?'yes':'no')||r.project&&r.project!==(t.project||'@none'))continue;
        if(!t.completed&&t.dueDate&&t.dueDate<r.today)overdue++;
        if(t.completed&&(!t.completedDate||t.completedDate>r.today)&&(!link||!active.has(link.id)))missing++;
      }
    }
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
  for(const row of db.prepare("SELECT DISTINCT project FROM events WHERE project<>''").all())projects.add(String(row.project));
  let where='revoked IS NULL AND day<=?';
  const args:(string|number)[]=[r.today];
  if(r.project){where+=' AND project=?';args.push(r.project==='@none'?'':r.project)}
  if(r.source){where+=' AND inbox=?';args.push(+(r.source==='inbox'))}
  if(r.repeat){where+=' AND repeat=?';args.push(+(r.repeat==='yes'))}
  const days=db.prepare('SELECT day,COUNT(*) count FROM events WHERE '+where+' GROUP BY day ORDER BY day').all(...args) as Report['days'];
  const period=where+' AND day BETWEEN ? AND ?';
  const groups=db.prepare('SELECT project,COUNT(*) count FROM events WHERE '+period+' GROUP BY project ORDER BY count DESC,project').all(...args,r.start,r.end) as Report['groups'];
  const quality=db.prepare('SELECT count(*) FILTER(WHERE day<due) early,count(*) FILTER(WHERE day=due) timely,count(*) FILTER(WHERE day>due) late,count(*) FILTER(WHERE due IS NULL) undated FROM events WHERE '+period).get(...args,r.start,r.end)!;
  const entries=r.day?db.prepare('SELECT id,task,title,day,at,project FROM events WHERE '+where+' AND day=? ORDER BY at DESC,id LIMIT 50 OFFSET ?')
    .all(...args,r.day,Math.max(0,Math.trunc(r.skip||0))).map(row=>({...row,path:null,offset:null,current:null,...ids.get(String(row.task))})) as unknown as Entry[]:[];
  const breakdown:Record<string,string>={};
  for(const row of db.prepare('SELECT day,project,count(*) n FROM events WHERE '+where+' GROUP BY day,project ORDER BY day,n DESC').all(...args)){
    const day=String(row.day),prev=breakdown[day]||'';
    if(prev.length<60)breakdown[day]=prev+(prev?'，':'')+(row.project||'未分配项目')+' '+row.n+' 项';
  }
  return {breakdown,days,groups,quality:Object.values(quality).map(Number),first:days[0]?.day??'',entries,missing,overdue,projects:[...projects].sort(),warning};
}
