import { isInboxFile, type Backlink, type Entry, type IndexState, type Note, type NoteChoice, type NoteProperty, type SearchResult, type TaskDeadlineCounts, type TaskItem } from '../../../src/shared/contracts.ts';
import { isTemplate, noteChoices, noteTitle, searchText, wikiResolver } from '../../../src/shared/knowledge.ts';
import { extractKnowledge } from '../../../src/shared/markdown-knowledge.ts';
import { extractNoteProperties } from './note-properties.ts';
import type { Vault } from './vault.ts';

const scanConcurrency = 8;

export type IndexedNote = NoteChoice & {
  inbox: boolean;
  text: string;
  folded: string;
  stamp?: string;
  cached?:boolean;
  revision: string;
  tags: string[];
  links: ReturnType<typeof extractKnowledge>['links'];
  tasks: ReturnType<typeof extractKnowledge>['tasks'];
  noteProperty: NoteProperty;
};

export function parse(path: string, note: Note, stamp?: string): IndexedNote {
  const title = noteTitle(path);
  const extracted = extractKnowledge(note.text);
  const prop = extractNoteProperties(path, title, note.text);
  const noteProperty: NoteProperty = {
    ...prop,
    ...(extracted.tags.length ? { tags: extracted.tags } : {}),
    ...(extracted.links.length ? { links: extracted.links.map((item) => item.target) } : {}),
  };
  return { path, title, inbox: isInboxFile(path, note.text), text: note.text, folded: searchText(note.text),
    revision: note.revision, stamp, ...extracted, noteProperty };
}

function matchingSnippet(item: IndexedNote, keyword: string) {
  const position = keyword ? (item.folded||searchText(item.text)).indexOf(keyword) : -1;
  const start = Math.max(0, position - 28);
  const end = start + 120;
  const text = item.text.slice(start, end).replace(/\s+/g, ' ').trim();
  return (start ? '…' : '') + text + (item.text.length > end ? '…' : '');
}

export class KnowledgeIndex {
  private readonly vault: Vault;
  private docs = new Map<string, IndexedNote>();
  private running: Promise<void> | null = null;
  private generation = 0;
  private revision = 0;
  private skipped = 0;
  private relationships: Map<string, Backlink[]> | null = null;
  private cachedTags: IndexState['tags'] | null = null;
  private activeInbox=0;
  private cachedActiveTaskCount: number | null = null;
  private cachedProperties: NoteProperty[] | null = null;
  private closed = false;
  private ready = false;
  mirror?:(changes:[string,IndexedNote|null][])=>void;
  values(){return this.docs.values()}
  private touched=new Set<string>();
  private staging=false;
  begin(){
    this.generation++;this.staging=true;this.touched.clear();this.signal();
  }
  receive(changes:[string,IndexedNote|null][]){
    for(const [key,value] of changes)if(value)this.docs.set(key,value);else this.docs.delete(key);
    if(changes.length){this.mirror?.(changes);this.changed()}
  }
  append(notes:IndexedNote[]){
    if(!this.staging||this.closed)return;
    if(this.mirror)for(const note of notes)note.folded='';
    this.receive(notes.filter(n=>!this.touched.has(n.path)).map(n=>[n.path,n]));
  }
  finish(seen:Set<string>,skipped:number){
    if(this.closed||!this.staging)return;
    this.receive([...this.docs.keys()].filter(p=>!seen.has(p)&&!this.touched.has(p)).map(p=>[p,null]));
    this.skipped=skipped;this.staging=false;this.ready=true;this.touched.clear();this.changed();
  }
  abandon(){this.staging=false;this.touched.clear();this.signal()}


  constructor(vault: Vault, privateNotify?: () => void) {
    this.vault = vault;
    this.notify = privateNotify;
  }

  private notify?: () => void;
  private queued = false;
  private pulse?:NodeJS.Timeout;
  private lastPulse=0;
  private signal() {
    if (!this.notify || this.queued || this.closed) return;
    if(this.staging&&Date.now()-this.lastPulse<250){
      this.pulse??=setTimeout(()=>{this.pulse=undefined;this.signal()},250);
      return;
    }
    clearTimeout(this.pulse);this.pulse=undefined;this.lastPulse=Date.now();
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (!this.closed) this.notify?.();
    });
  }

  async refreshFile(path:string) {
    if (this.closed || !/\.md$/i.test(path) || isTemplate(path)) return;
    const existing=this.docs.get(path);
    const {note,stamp}=await this.vault.indexFile(path,existing?.stamp);
    if (this.closed || this.docs.get(path)!==existing || !note) return;
    if (existing?.revision===note.revision&&!existing.cached) { existing.stamp=stamp; return; }
    this.record(path,note);
    const current=this.docs.get(path);
    if(current){current.stamp=stamp;this.mirror?.([[path,current]])}
  }

  reset(){
    this.generation++;this.staging=false;this.ready=false;this.touched.clear();this.docs.clear();this.changed();
  }
  close() {
    clearTimeout(this.pulse);this.closed = true;
  }

  private changed() {
    this.revision++;
    this.signal();
    this.relationships = null;
    this.cachedTags = null;
    this.cachedActiveTaskCount = null;
    this.cachedProperties = null;
  }

  record(path: string, note: Note) {
    if (!/\.md$/i.test(path) || isTemplate(path)||this.vault.exclude?.(path,true)) return;
    this.generation++;
    try {
      this.docs.set(path, parse(path, note));
    } catch {
      // 笔记已经写入磁盘。解析失败时移除旧结果，由后台扫描重新检查。
      this.docs.delete(path);
    }
    if(this.staging)this.touched.add(path);
    this.mirror?.([[path,this.docs.get(path)??null]]);
    this.changed();
  }

  remove(path: string) {
    // 取消任何正在读取旧文件列表的扫描，避免刚移除的记录被写回索引。
    this.generation++;
    if(this.staging)this.touched.add(path);
    this.mirror?.([[path,null]]);
    if (this.docs.delete(path)) this.changed();
  }

  tasks(): TaskItem[] {
    return [...this.docs.values()]
      .filter((note) => note.tasks.length)
      .sort((a, b) => a.path.localeCompare(b.path, 'zh-CN', { numeric: true }))
      .flatMap(({ path, title, revision, tasks, inbox }) =>
        tasks.map((task) => ({ ...task, path, title, revision, inbox })));
  }

  taskDeadlineCounts(date: string): TaskDeadlineCounts | null {
    if (!this.ready || this.closed) return null;
    const counts = { dueToday: 0, overdue: 0 };
    for (const note of this.docs.values()) {
      for (const task of note.tasks) {
        if (task.completed || !task.dueDate) continue;
        if (task.dueDate === date) counts.dueToday++;
        else if (task.dueDate < date) counts.overdue++;
      }
    }
    return counts;
  }

  noteProperties(): NoteProperty[] {
    if (!this.cachedProperties) {
      this.cachedProperties = [...this.docs.values()].filter((doc) => !doc.inbox)
        .sort((a, b) => a.path.localeCompare(b.path, 'zh-CN', { numeric: true }))
        .map((note) => note.noteProperty);
    }
    return this.cachedProperties;
  }

  async refreshChangedFiles(entries: Entry[]) {
    this.generation++;
    const running = this.running;
    if (running) await running;
    await this.refresh(entries);
  }

  refresh(entries: Entry[]) {
    if (this.running || this.closed) return this.running ?? Promise.resolve();
    const generation = this.generation;
    this.running = this.scan(entries, generation).finally(() => { this.running = null; });
    return this.running;
  }

  private async scan(entries: Entry[], generation: number) {
    const next = new Map<string, IndexedNote>();
    const scanned = new Map<string, IndexedNote>();
    let skipped = 0;
    let changed = false;
    const choices = noteChoices(entries).filter((note) => !isTemplate(note.path));
    let cursor = 0;
    const worker = async () => {
      while (generation === this.generation && !this.closed) {
        const choice = choices[cursor++];
        if (!choice) return;
        const { path } = choice;
        try {
          const existing = this.docs.get(path);
          const {stamp,note}=await this.vault.indexFile(path,existing?.stamp);
          if (existing && stamp === existing.stamp) {
            scanned.set(path, existing);
            continue;
          }
          if (note) {
            if (existing?.revision === note.revision&&!existing.cached) {
              scanned.set(path, { ...existing, stamp });
            } else {
              scanned.set(path, parse(path, note, stamp));
              changed = true;
            }
          }
        } catch {
          skipped++;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(scanConcurrency, choices.length) }, () => worker()));
    // 扫描期间的应用内保存会立即更新索引，旧扫描结果不能覆盖新版本。
    if (generation !== this.generation || this.closed) return;
    // 并发读取后仍按文件树顺序生成索引，避免关系和结果顺序随 I/O 完成时序变化。
    for (const { path } of choices) {
      const note = scanned.get(path);
      if (note) next.set(path, note);
    }
    if (changed || next.size !== this.docs.size || skipped !== this.skipped ||
        [...this.docs.keys()].some((file) => !next.has(file))) this.changed();
    const delta:[string,IndexedNote|null][]=[];
    for(const [key,value] of next)if(this.docs.get(key)?.revision!==value.revision)delta.push([key,value]);
    for(const key of this.docs.keys())if(!next.has(key))delta.push([key,null]);
    if(delta.length)this.mirror?.(delta);
    if(this.staging)for(const [p] of delta)this.touched.add(p);
    this.docs = next;
    this.skipped = skipped;
    if(!this.ready)this.signal();
    if(!this.staging)this.ready = true;
  }

  state(): IndexState {
    if (!this.cachedTags) {
      const tags = new Map<string, { tag: string; count: number }>();
      for (const doc of this.docs.values()) {
      if (doc.inbox) continue;
        for (const tag of doc.tags) {
          const key = tag.toLowerCase();
          const item = tags.get(key);
          if (item) item.count++;
          else tags.set(key, { tag, count: 1 });
        }
      }
      this.cachedTags = [...tags.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
    }
    if(this.cachedActiveTaskCount===null){
      this.activeInbox=0;this.cachedActiveTaskCount=0;
      for(const doc of this.docs.values())for(const task of doc.tasks)if(!task.completed){
        this.cachedActiveTaskCount++;
        if(doc.inbox)this.activeInbox++;
      }
    }
    return { root: this.vault.root, revision: this.revision, indexing: !this.ready||this.staging, skipped: this.skipped,
      tags: this.cachedTags, inboxTaskCount:this.activeInbox,activeTaskCount: this.cachedActiveTaskCount };
  }

  search(query: string, tag: string): SearchResult[] {
    return this.query(query,tag,'全部','',80).items;
  }

  query(query:string,tag:string,scope:string,dir:string,limit:number,cancelled=()=>false,hits?:Map<string,string>,sort="相关性",hydrate=(item:IndexedNote)=>item) {
    const keyword = searchText(query.trim());
    const filters=tag.normalize('NFC').toLowerCase().split(/[\s,，#]+/).filter(Boolean);
    const prefix=searchText(dir.trim().replace(/\\/g,'/').replace(/\/+$/,''));
    const matches: Array<{ item: IndexedNote; score: number }> = [];
    for (const item of this.docs.values()) {
      if(cancelled())return {items:[],total:0};
      if (item.inbox) continue;
      if (!filters.every(filter=>item.tags.some(v=>v.toLowerCase()===filter)))continue;
      if(prefix&&!searchText(item.path).startsWith(prefix+'/'))continue;
      const title = searchText(item.title);
      const path = searchText(item.path);
      const body=()=>item.cached&&hits?hits.get(item.path)===item.stamp:
        (item.folded||searchText(hydrate(item).text)).includes(keyword);
      const score = !keyword?0:scope==='正文'?(body()?4:-1):scope==='路径'?(path.includes(keyword)?3:-1):
        scope==='标题'?(title.includes(keyword)?0:-1):title === keyword ? 0 : title.startsWith(keyword) ? 1
        : title.includes(keyword) ? 2 : path.includes(keyword) ? 3 : body() ? 4 : -1;
      if (score >= 0) matches.push({ item, score });
    }
    const mtime=(n:IndexedNote)=>Number(n.stamp?.split(':')[1]??0);
    const items=matches.sort((a, b) => cancelled()?0:(sort==='修改时间'?mtime(b.item)-mtime(a.item):sort==='相关性'?a.score-b.score:0)||a.item.path.localeCompare(b.item.path, 'zh-CN'))
      .slice(0, Math.min(100000,Math.max(1,limit))).map(({item,score})=>{if(cancelled())throw Error("取消");item=hydrate(item);return ({
        path:item.path,title:item.title,snippet:matchingSnippet(item,keyword),
        ...(score===4?{line:item.text.split(/\r?\n/).findIndex(l=>searchText(l).includes(keyword))+1}:{})
      })});
    return {items,total:matches.length};
  }

  graph() {
    const notes = [...this.docs.values()].filter((doc) => !doc.inbox).map(({ path, title,tags }) => ({ path, title,...tags.length?{tags}:{} }));
    const resolve = wikiResolver(notes);
    const links = [];
    for (const doc of this.docs.values()) {
      if (doc.inbox) continue;
      const connected = new Set<string>();
      for (const link of doc.links) {
        const [target, second] = resolve(link.target);
        if (!target || second || target.path === doc.path || connected.has(target.path)) continue;
        connected.add(target.path);
        links.push({ from: doc.path, to: target.path });
      }
    }
    return { notes, links };
  }

  backlinks(path: string): Backlink[] {
    if (!this.relationships) {
      const resolve = wikiResolver([...this.docs.values()].filter((doc) => !doc.inbox));
      const relationships = new Map<string, Backlink[]>();
      for (const doc of this.docs.values()) {
      if (doc.inbox) continue;
        const seen = new Set<string>();
        for (const link of doc.links) {
          const [destination, second] = resolve(link.target);
          if (!destination || second || destination.path === doc.path || seen.has(destination.path)) continue;
          seen.add(destination.path);
          const backlink = { path: doc.path, title: doc.title, line: link.line };
          const links = relationships.get(destination.path);
          if (links) links.push(backlink);
          else relationships.set(destination.path, [backlink]);
        }
      }
      this.relationships = relationships;
    }
    return this.relationships.get(path) ?? [];
  }
}
