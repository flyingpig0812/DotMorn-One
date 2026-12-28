// Keep range-preserving YAML edits and formula evaluation identical in both hosts.
// Only snapshot and compare-and-swap cross the native boundary.
import type {BatchNotePropertyChange,BatchNotePropertyResult,Note,NoteProperty,NotePropertyChange} from '../shared/contracts.ts';
import type {BaseEditorRequest, BaseManageRequest} from '../shared/bases.ts';
import {readNoteProperty,replaceNoteProperty} from '../shared/documents/note-properties.ts';
import {evaluateBase} from '../shared/documents/bases.ts';
import {describeBaseEditor,changeBaseView,manageBaseView} from '../shared/documents/base-editor.ts';

type Call=<T>(op:string,...args:unknown[])=>Promise<T>;
type Snapshot={note:Note|null;properties:NoteProperty[]};
export async function documentRequest(channel:string,args:unknown[],call:Call){
  async function edit(c:NotePropertyChange){
    const n=await call<Note|null>('snapshot',c.root,c.path);
    if(!n||n.revision!==c.revision)return false;
    const text=replaceNoteProperty(n.text,c.field,c.value);
    return call<boolean>('commit',c.root,c.path,c.revision,text,c.field);
  }
  if(channel==='knowledge:read-property'){
    const [root,path,field]=args as string[];
    const n=await call<Note|null>('snapshot',root,path);
    if(!n)throw Error('笔记已移动或删除。');
    return {revision:n.revision,value:readNoteProperty(n.text,field)};
  }
  if(channel==='knowledge:set-property')return edit(args[0] as NotePropertyChange);
  if(channel==='knowledge:batch-set-property'){
    const change=args[0] as BatchNotePropertyChange;
    if(!Array.isArray(change.items)||!change.items.length||change.items.length>200)throw Error('批量属性修改请求无效或超出单次 200 篇上限。');
    const items=new Map(change.items.map(item=>[item.path,item.revision]));
    await call('snapshot-batch',change.root,[...items.keys()]);
    const result:BatchNotePropertyResult={updated:[],conflicts:[],failed:[]};
    for(const [path,revision] of items){
      try{
        const ok=await edit({...change,path,revision});
        (ok?result.updated:result.conflicts).push(path);
      }catch(e){result.failed.push({path,message:e instanceof Error?e.message:'写入失败。'})}
    }
    return result;
  }
  if(channel==='base:view'||channel==='base:edit-state'){
    const {note,properties}=await call<Snapshot>('snapshot',args[0],args[1]);
    if(!note)throw Error('数据库已移动或删除。');
    return channel==='base:view'?evaluateBase(note.text,properties,args[2] as number|string)
      :describeBaseEditor(note.text,note.revision,args[2] as number|null,properties);
  }
  if(channel!=='base:manage-view'&&channel!=='base:save-edit'&&channel!=='base:preview-edit')throw Error('未知的数据库操作');
  const request=args[0] as BaseEditorRequest|BaseManageRequest;
  const {note,properties}=await call<Snapshot>('snapshot',request.root,request.path);
  if(!note||note.revision!==request.revision)return {ok:false};
  const {updated,selected}='action' in request?manageBaseView(note.text,request.action)
    :changeBaseView(note.text,request.view,request.change);
  const result=evaluateBase(updated,properties,selected);
  if(channel!=='base:preview-edit'&&!await call('commit',request.root,request.path,request.revision,updated))return {ok:false};
  return {ok:true,result};
}
