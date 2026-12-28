import {useEffect,useEffectEvent,useRef,useState} from 'react';
import {EditorView,keymap} from '@codemirror/view';
import {EditorState} from '@codemirror/state';
import {defaultKeymap,history,historyKeymap,redo,undo} from '@codemirror/commands';
import {markdown} from '@codemirror/lang-markdown';
import {defaultHighlightStyle,syntaxHighlighting} from '@codemirror/language';
import {ArrowLeft,Bold,BookOpen,CheckSquare,Code2,FilePenLine,Heading2,Paperclip,Redo2,Save,Undo2} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {phone} from '../platform/mobile.ts';
import {platform} from '../platform/index.ts';
import {defaults,errors} from '../shared/attachment-formats.ts';
import {Session,type OpenNote,type SaveState} from './session.ts';

function LocalImage({note,path,alt}:{note:string;path:string;alt:string}){
  const [uri,set]=useState('');
  useEffect(()=>{
    let live=true;
    if(path&&!/^(?:[a-z]+:|\/)/i.test(path))void platform.attachments.image(note,path).then(url=>{if(live)set(url||'')}).catch(()=>{});
    return ()=>{live=false};
  },[note,path]);
  return uri?<img src={uri} alt={alt}/>:<span>{alt||'图片暂不可用'}</span>;
}

async function upload(root:string,note:string,file:File){
  const items=[{name:file.name,size:file.size}];
  const options={...defaults,duplicate:'reuse'};
  const invalid=errors(items,options);
  if(invalid.length||file.size>24*1024*1024)throw Error(invalid.join('，')||'移动端只支持不超过 24 MB 的单个附件');
  const api=platform.attachments;
  const id=await api.beginAssets(root,note,items,'Assets',options);
  try{
    const step=256*1024;
    for(let i=0;i<file.size;i+=step)await api.assetChunk(id,0,new Uint8Array(await file.slice(i,i+step).arrayBuffer()));
    const [item]=await api.finishAssets(id);
    if(!item)throw Error('附件导入未完成');
    const label=item.label.replace(/[[\]\\]/g,'\\$&');
    const href=item.path.split('/').map(encodeURIComponent).join('/').replaceAll('(','%28').replaceAll(')','%29');
    return (item.image?'!':'')+'['+label+']('+href+')';
  }catch(error){await api.cancelAssets(id).catch(()=>{});throw error}
}

type Props={root:string;file:OpenNote;back:()=>void;switchTo:(file:OpenNote)=>void};
export default function PhoneEditor({root,file,back,switchTo}:Props){
  const host=useRef<HTMLDivElement>(null),view=useRef<EditorView|null>(null),picker=useRef<HTMLInputElement>(null);
  const [state,setState]=useState<SaveState>('已保存'),[message,setMessage]=useState('');
  const [preview,show]=useState(false),[reading,read]=useState(file.note.text);
  const [busy,lock]=useState(false),[uploadError,warn]=useState('');
  const [session]=useState(()=>new Session(platform.desktop,root,file,(s,reason)=>{setState(s);setMessage(reason||'')}));
  useEffect(()=>{
    const instance=new EditorView({
      parent:host.current!,
      state:EditorState.create({doc:file.note.text,extensions:[
        EditorView.lineWrapping,history(),markdown(),syntaxHighlighting(defaultHighlightStyle,{fallback:true}),
        EditorView.contentAttributes.of({'aria-label':'笔记正文','autocorrect':'off','spellcheck':'false','autocapitalize':'off'}),
        keymap.of([...historyKeymap,...defaultKeymap]),
        EditorView.updateListener.of(e=>{
          if(e.docChanged)session.change(e.state.doc.toString().replace(/\n/g,file.note.text.includes('\r\n')?'\r\n':'\n'),e.state.selection.main.head,e.view.composing);
        }),
      ]})});
    view.current=instance;
    // Chromium delivers the commit on EditContext when CodeMirror uses it.
    // Other WebViews dispatch on the contenteditable element.
    const ime=(instance.contentDOM as HTMLElement&{editContext?:EventTarget|null}).editContext??instance.contentDOM;
    const begin=()=>session.compositionStart();
    const commit=()=>session.compositionEnd();
    ime.addEventListener('compositionstart',begin);
    ime.addEventListener('compositionend',commit);
    instance.contentDOM.addEventListener('blur',commit);
    const protect=()=>{
      if(instance.composing)void session.snapshot();
      else void session.flush(true).catch(()=>{});
    };
    const hide=()=>{if(document.hidden)protect()};
    const close=platform.shell.onCloseRequested(()=>void session.flush().then(()=>platform.shell.allowClose()).catch(()=>{}));
    window.addEventListener('pagehide',protect);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      close();
      window.removeEventListener('pagehide',protect);
      document.removeEventListener('visibilitychange',hide);
      ime.removeEventListener('compositionstart',begin);
      ime.removeEventListener('compositionend',commit);
      instance.contentDOM.removeEventListener('blur',commit);
      instance.destroy();session.dispose();
    };
  },[file,session]);

  function wrap(before:string,after='',placeholder=''){
    const editor=view.current;
    if(!editor)return;
    const {from,to}=editor.state.selection.main;
    const content=editor.state.sliceDoc(from,to)||placeholder;
    const start=from+before.length;
    editor.dispatch({changes:{from,to,insert:before+content+after},
      selection:{anchor:start,head:start+content.length},scrollIntoView:true});
    editor.focus();
  }
  async function guarded(work:()=>Promise<void>){
    if(busy)return;
    lock(true);warn('');
    try{await work()}catch(error){warn(error instanceof Error?error.message:String(error))}
    finally{lock(false)}
  }
  function save(leave=false){
    void guarded(async()=>{
      view.current?.contentDOM.blur();
      await session.flush();
      if(leave)back();
    });
  }
  const handleBack=useEffectEvent(()=>{
    if(busy)return;
    if(preview)show(false);
    else save(true);
  });
  useEffect(()=>phone.onBack(handleBack),[]);

  function copy(){
    void guarded(async()=>{
      const text=session.content;
      const name=file.path.split('/').pop()!.replace(/\.md$/i,'')+'-副本-'+Date.now();
      const created=await platform.vault.create(name,text);
      if(session.content!==text)throw Error('已生成副本，正文又有新修改，请再次保存。');
      await session.copied();
      switchTo(created);
    });
  }
  return <section className="phone-editor">
    <header className="phone-bar">
      <button aria-label="返回笔记" disabled={busy} onClick={()=>save(true)}><ArrowLeft/></button>
      <div><strong>{file.path.split('/').pop()!.replace(/\.md$/i,'')}</strong><small aria-live="polite">{busy?'正在处理':state}</small></div>
      <button aria-label={preview?'编辑正文':'预览笔记'} onClick={()=>{
        if(!preview){read(session.content);view.current?.contentDOM.blur()}
        show(!preview);
      }}>{preview?<FilePenLine/>:<BookOpen/>}</button>
      <button disabled={busy} aria-label="保存笔记" onClick={()=>save()}><Save/></button>
    </header>
    {(message||uploadError)&&<aside className="phone-warning" role="alert">{message||uploadError}
      {(state==='内容冲突'||state==='保存失败')&&<button disabled={busy} onClick={copy}>另存副本</button>}</aside>}
    <div className="phone-doc" ref={host} hidden={preview}/>
    {preview?<article className="phone-reading">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
        img:({src,alt})=><LocalImage note={file.path} path={typeof src==='string'?src:''} alt={alt||''}/>,
        a:({children})=><span className="phone-link">{children}</span>,
      }}>{reading}</ReactMarkdown>
    </article>:<footer className="phone-tools">
      <button aria-label="撤销" onClick={()=>view.current&&undo(view.current)}><Undo2/></button>
      <button aria-label="重做" onClick={()=>view.current&&redo(view.current)}><Redo2/></button>
      <button aria-label="二级标题" onClick={()=>wrap('## ')}><Heading2/></button>
      <button aria-label="加粗" onClick={()=>wrap('**','**','加粗')}><Bold/></button>
      <button aria-label="任务" onClick={()=>wrap('- [ ] ')}><CheckSquare/></button>
      <button aria-label="代码块" onClick={()=>wrap('\x60\x60\x60\n','\n\x60\x60\x60')}><Code2/></button>
      <button aria-label="添加附件" disabled={busy} onClick={()=>picker.current?.click()}><Paperclip/></button>
      <input hidden type="file" ref={picker} accept="image/*,audio/*,video/*,.pdf,.txt,.csv" onChange={e=>{
        const item=e.target.files?.[0];e.target.value='';
        if(item)void guarded(async()=>{wrap(await upload(root,file.path,item));await session.flush()});
      }}/>
    </footer>}
  </section>;
}
