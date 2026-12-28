import type {DesktopApi,Note} from '../shared/contracts.ts';

type Backend = Pick<DesktopApi,'save'|'writeDraft'|'clearDraft'>;
export type OpenNote={path:string;note:Note};
export type SaveState='已保存'|'编辑中'|'保存中'|'内容冲突'|'保存失败';

export function documentId(){
  // WebViews with a private protocol do not all expose crypto.randomUUID.
  if(globalThis.crypto.randomUUID)return globalThis.crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=bytes[6]&15|64;
  bytes[8]=bytes[8]&63|128;
  return [...bytes].map((n,i)=>([4,6,8,10].includes(i)?'-':'')+n.toString(16).padStart(2,'0')).join('');
}

/** Single writer per open note. Keep a revision for each completed save,
 * including the case where another edit arrives while the IPC is pending. */
export class Session{
  private serial:Promise<void>=Promise.resolve();
  private draftTimer?:ReturnType<typeof setTimeout>;
  private timer?:ReturnType<typeof setTimeout>;
  private text:string;
  private base:Note;
  private cursor=0;
  private sequence=0;
  private drafting=false;
  private conflict=false;
  private readonly id=documentId();
  private live=true;
  private api:Backend;
  private root:string;
  private file:OpenNote;
  private report:(state:SaveState,reason?:string)=>void;
  constructor(api:Backend,root:string,file:OpenNote,report:(state:SaveState,reason?:string)=>void){
    this.api=api;
    this.root=root;
    this.file=file;
    this.report=report;
    this.text=file.note.text;
    this.base=file.note;
  }
  get content(){return this.text}
  get dirty(){return this.base.text!==this.text}
  private say(s:SaveState,error?:unknown){if(this.live)this.report(s,error instanceof Error?error.message:error===undefined?undefined:String(error))}
  private queue(task:()=>Promise<void>){
    const result=this.serial.then(task);
    this.serial=result.catch(()=>{});
    return result;
  }
  change(text:string,cursor:number,composing=false){
    this.text=text;
    this.cursor=cursor;
    this.sequence++;
    clearTimeout(this.draftTimer);
    clearTimeout(this.timer);
    if(!this.conflict)this.say('编辑中');
    this.draftTimer=setTimeout(()=>this.snapshot(),160);
    if(!composing&&!this.conflict)this.timer=setTimeout(()=>void this.flush(true).catch(()=>{}),1100);
  }
  compositionStart(){
    clearTimeout(this.timer);
  }
  compositionEnd(){
    // Also retire any obsolete draft when composition was cancelled or
    // reverted and the document is already identical to the saved version.
    if(this.live&&!this.conflict&&(this.dirty||this.drafting)){
      clearTimeout(this.timer);
      this.timer=setTimeout(()=>void this.flush(true).catch(()=>{}),1100);
    }
  }
  private async draft(){
    if(!this.sequence||!this.dirty)return;
    this.drafting=true;
    await this.api.writeDraft(this.root,{documentId:this.id,sequence:this.sequence,
      path:this.file.path,windowId:'mobile',content:this.text,baseRevision:this.base.revision,
      cursor:this.cursor,anchor:this.cursor});
  }
  snapshot(){
    clearTimeout(this.draftTimer);
    return this.queue(()=>this.draft()).catch(error=>this.say(this.conflict?'内容冲突':'保存失败',error));
  }
  private async clear(sequence:number){
    if(this.drafting){
      await this.api.clearDraft(this.root,{documentId:this.id,sequence});
      this.drafting=false;
    }
  }
  flush(automatic=false){
    clearTimeout(this.draftTimer);
    clearTimeout(this.timer);
    return this.queue(async()=>{
      try{
        if(this.conflict){await this.draft();throw Error('磁盘内容已改变，当前编辑仍保留，请另存副本。')}
        while(this.dirty){
          this.say('保存中');
          const text=this.text,sequence=this.sequence;
          // A write failure must not discard the recovery copy.
          await this.draft();
          const saved=await this.api.save(this.file.path,text,this.base.revision,this.root,automatic);
          if(!saved.ok){
            this.conflict=true;
            await this.draft();
            throw Error('原文件已被修改或移走，已暂停自动保存。可将编辑内容另存为新笔记。');
          }
          this.base=saved.note;
          if(text===this.text&&this.base.text!==text)this.text=this.base.text;
          if(this.sequence===sequence)await this.clear(sequence);
          if(automatic&&this.dirty){
            await this.draft();
            this.say('编辑中');
            return;
          }
        }
        await this.clear(this.sequence);
        this.say('已保存');
      }catch(error){
        this.say(this.conflict?'内容冲突':'保存失败',error);
        throw error;
      }
    });
  }
  async copied(){
    clearTimeout(this.draftTimer);
    clearTimeout(this.timer);
    await this.queue(()=>this.clear(this.sequence));
  }
  dispose(){
    this.live=false;
    clearTimeout(this.draftTimer);
    clearTimeout(this.timer);
  }
}
