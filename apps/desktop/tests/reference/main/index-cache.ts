import {createHash,randomUUID} from 'node:crypto';
import {promises as fs,existsSync,statSync,realpathSync,lstatSync,mkdirSync,renameSync,unlinkSync,readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import type {IndexedNote} from './knowledge-index.ts';
import {searchText} from '../../../src/shared/knowledge.ts';

const version=39;
export function cachePath(profile:string,root:string){
  return path.join(profile,'indexes',createHash('sha256').update(path.resolve(root)).digest('hex'),'index.sqlite');
}
const suffixes=['','-wal','-shm','-journal'];
function safeFile(file:string){
  let info;
  try{info=lstatSync(file)}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e}
  if(!info.isFile()||info.nlink!==1||info.isSymbolicLink())throw Error('索引文件位置无效');
  return true;
}
// All cache operations are confined to the profile and a derived directory, never a caller-provided database.
function location(profile:string,root:string,create:boolean){
  const file=cachePath(profile,root);
  for(const dir of [path.dirname(path.dirname(file)),path.dirname(file)]){
    if(!existsSync(dir)){
      if(!create)return;
      mkdirSync(dir,{recursive:true,mode:0o700});
    }
    const info=lstatSync(dir);
    if(!info.isDirectory()||info.isSymbolicLink()||path.relative(realpathSync.native(profile),realpathSync.native(dir))!==path.relative(profile,dir))
      throw Error('拒绝链接目录');
  }
  for(const suffix of suffixes)safeFile(file+suffix);
  return file;
}
export async function orphanCaches(profile:string,roots:string[]){
  const known=new Set(roots.map(r=>path.basename(path.dirname(cachePath(profile,r)))));
  const base=path.join(profile,'indexes'),result:{id:string;bytes:number}[]=[];
  const parent=await fs.lstat(base).catch(()=>undefined);
  if(!parent?.isDirectory()||parent.isSymbolicLink())return result;
  for(const entry of await fs.readdir(base,{withFileTypes:true})){
    const id=entry.name;
    if(!entry.isDirectory()||known.has(id)||!(/^[a-f0-9]{64}$/).test(id))continue;
    const file=path.join(base,id,'index.sqlite');
    try{
      const marker=await fs.lstat(file+'.managed');
      if(!marker.isFile()||marker.nlink!==1||marker.size!==64||await fs.readFile(file+'.managed','utf8')!==id)continue;
      const info=await fs.lstat(file);
      if(!info.isFile()||info.nlink!==1)continue;
      const wal=await fs.lstat(file+'-wal').catch(()=>undefined);
      result.push({id:id.slice(0,12),bytes:info.size+(wal?.isFile()?wal.size:0)});
    }catch{continue}
  }
  return result;
}
export function clearCache(profile:string,root:string){
  const file=location(profile,root,false);
  if(!file)return;
  // A marker is created only after this app has successfully initialized or recognized its schema.
  const marker=file+'.managed';
  if(!safeFile(marker)||readFileSync(marker,'utf8')!==path.basename(path.dirname(file)))throw Error('无法确认缓存归属');
  for(const suffix of suffixes)if(safeFile(file+suffix))unlinkSync(file+suffix);
}
function initialize(db:DatabaseSync,writable:boolean,file:string){
  db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA cache_size=-8192');
  const original=Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if(original>version||![0,38,version].includes(original))throw Error('不兼容的索引版本');
  if(!writable){
    if(original<38)throw Error('初始化尚未完成');
    db.exec('PRAGMA query_only=ON');return;
  }
  const schema=new Set(db.prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").all().map(r=>String(r.name)));
  if(original===0&&schema.size)throw Error('未知数据库');
  if(original===38&&!schema.has('docs'))throw Error('旧版结构无法识别');
  if((statSync(file).mode&0o222)===0)throw Error('只读');
  if(db.prepare('PRAGMA quick_check(1)').get()?.quick_check!=='ok')throw Error('integrity');
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; BEGIN IMMEDIATE');
  try{
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS index_metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS index_errors(path TEXT PRIMARY KEY,reason TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS docs(path TEXT UNIQUE NOT NULL,stamp TEXT NOT NULL,payload TEXT NOT NULL,body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS docs_stamp ON docs(stamp);
      CREATE VIRTUAL TABLE IF NOT EXISTS terms USING fts5(body,content='docs',content_rowid='rowid',tokenize='trigram');
      CREATE TRIGGER IF NOT EXISTS docs_ai AFTER INSERT ON docs BEGIN
        INSERT INTO terms(rowid,body) VALUES(new.rowid,new.body); END;
      CREATE TRIGGER IF NOT EXISTS docs_ad AFTER DELETE ON docs BEGIN
        INSERT INTO terms(terms,rowid,body) VALUES('delete',old.rowid,old.body); END;
      CREATE TRIGGER IF NOT EXISTS docs_au AFTER UPDATE ON docs BEGIN
        INSERT INTO terms(terms,rowid,body) VALUES('delete',old.rowid,old.body);
        INSERT INTO terms(rowid,body) VALUES(new.rowid,new.body); END;
    `);
    if(original!==version||['terms','docs_ai','docs_ad','docs_au','docs'].some(k=>!schema.has(k)))
      db.exec("INSERT INTO terms(terms) VALUES('rebuild')");
    db.prepare('INSERT OR IGNORE INTO schema_migrations VALUES(?,?)').run(version,Date.now());
    db.exec('PRAGMA user_version=39; COMMIT');
  }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
  const marker=file+'.managed';
  if(!safeFile(marker))writeFileSync(marker,path.basename(path.dirname(file)),{flag:'wx',mode:0o600});
}
export type Store={
  stamps():Map<string,string>;bytes():number; valid(p:string,s:string):boolean; get(p:string,s:string):IndexedNote|undefined;
  matches(q:string):Map<string,string>|undefined; write(notes:IndexedNote[]):void;prune(seen:Set<string>,check?:()=>void):void;
  complete(errors:string[]):void; close():void;
}
export async function cache(profile:string,root:string,writable=false,retry=true):Promise<Store|undefined>{
  const file=location(profile,root,writable);
  if(!file||!writable&&!existsSync(file))return;
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(file,{readOnly:!writable,allowExtension:false});
  try{
    initialize(db,writable,file);
    const stampFor=db.prepare('SELECT stamp FROM docs WHERE path=?');
    const read=db.prepare('SELECT payload FROM docs WHERE path=? AND stamp=?');
    const find=db.prepare('SELECT path,stamp FROM docs WHERE rowid IN (SELECT rowid FROM terms WHERE terms MATCH ?)');
    const put=writable?db.prepare('INSERT INTO docs(path,stamp,payload,body) VALUES(?,?,?,?) ON CONFLICT(path) DO UPDATE SET stamp=excluded.stamp,payload=excluded.payload,body=excluded.body'):null;
    return {
      stamps:()=>new Map(db.prepare('SELECT path,stamp FROM docs').all().map(r=>[String(r.path),String(r.stamp)])),
      bytes:()=>['','-wal'].reduce((n,s)=>n+(existsSync(file+s)?statSync(file+s).size:0),0),
      valid(p:string,stamp:string){return stampFor.get(p)?.stamp===stamp},
      get(p:string,stamp:string):IndexedNote|undefined{
        const row=read.get(p,stamp);
        if(!row)return;
        const doc=JSON.parse(String(row.payload));
        if(doc.path!==p||doc.stamp!==stamp||typeof doc.text!=='string'||!Array.isArray(doc.tags)||!Array.isArray(doc.tasks)||!Array.isArray(doc.links))return;
        return {...doc,folded:searchText(doc.text)};
      },
      matches(q:string){
        if(!q)return;
        if([...q].length<3||q.includes('\0'))return new Map(db.prepare("SELECT path,stamp FROM docs WHERE instr(body,?)>0").all(q).map(r=>[String(r.path),String(r.stamp)]));
        return new Map(find.all('"'+q.replaceAll('"','""')+'"').map(r=>[String(r.path),String(r.stamp)]));
      },
      write(notes:IndexedNote[]){
        if(!put||!notes.length)return;
        db.exec('BEGIN IMMEDIATE');
        try{
          for(const note of notes)put.run(note.path,note.stamp!,JSON.stringify({...note,folded:undefined}),note.folded);
          db.exec('COMMIT');
        }catch(e){db.exec('ROLLBACK');throw e}
      },
      prune(seen,check){
        if(!put)return;
        const remove=db.prepare('DELETE FROM docs WHERE path=?');
        const stale=db.prepare('SELECT path FROM docs').all().map(r=>String(r.path)).filter(p=>!seen.has(p));
        for(let n=0;n<stale.length;n+=100){
          check?.();
          db.exec('BEGIN IMMEDIATE');
          try{
            for(const p of stale.slice(n,n+100))remove.run(p);
            db.exec('COMMIT');
          }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
        }
      },
      complete(errors){
        if(!put)return;
        db.exec('BEGIN IMMEDIATE');
        try{
          db.exec('DELETE FROM index_errors');
          const add=db.prepare("INSERT OR IGNORE INTO index_errors VALUES(?,'无法索引')");
          for(const issue of errors)add.run(issue);
          db.prepare("INSERT OR REPLACE INTO index_metadata VALUES('updated',?)").run(String(Date.now()));
          db.exec('COMMIT');
        }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
      },
      close(){db.close()}
    };
  }catch(e){
    db.close();
    const corrupt=[11,26].includes(Number((e as {errcode?:number}).errcode)&255)||(e as Error).message==='integrity';
    if(!retry||!writable||!corrupt||!safeFile(file+'.managed')||
      readFileSync(file+'.managed','utf8')!==path.basename(path.dirname(file)))throw e;
    const recovery=path.join(path.dirname(file),'recovery-'+randomUUID());
    mkdirSync(recovery,{mode:0o700});
    const moved:string[]=[];
    try{
      for(const suffix of [...suffixes].reverse())if(safeFile(file+suffix)){
        renameSync(file+suffix,path.join(recovery,'index.sqlite'+suffix));moved.push(suffix);
      }
    }catch(error){
      for(const s of moved.reverse())renameSync(path.join(recovery,'index.sqlite'+s),file+s);
      throw error;
    }
    return await cache(profile,root,true,false);
  }
}
