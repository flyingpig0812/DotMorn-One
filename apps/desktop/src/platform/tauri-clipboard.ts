import {invoke} from '@tauri-apps/api/core';

type Operation='copy'|'cut'|'paste';
function clipboard(op:'read'|'write',value=''){
  return invoke<string>('work_command',{request:{op:'editorClipboard',args:[op,value]}});
}

// Keep the original CodeMirror handler for source vs. live copy and pasted files.
// Cut is dispatched only after the fallback text write has succeeded.
export async function editorCommand(action:Operation){
  const target=document.activeElement;
  if(!(target instanceof HTMLElement)||!target.isContentEditable)throw Error('编辑器未聚焦');
  const data=new DataTransfer();
  const send=(name:Operation)=>target.dispatchEvent(new ClipboardEvent(name,{bubbles:true,cancelable:true,clipboardData:data}));
  const selection=getSelection();
  const range=selection?.rangeCount?selection.getRangeAt(0).cloneRange():null;
  const before=target.textContent;
  const valid=()=>{
    const s=getSelection(),r=s?.rangeCount?s.getRangeAt(0):null;
    if(document.activeElement!==target||target.textContent!==before||range?.startContainer!==r?.startContainer||
       range?.endContainer!==r?.endContainer||range?.startOffset!==r?.startOffset||range?.endOffset!==r?.endOffset)
       throw Error('编辑目标已改变');
  };
  if(action!=='paste'){
    if(document.execCommand(action))return;
    if(send('copy'))throw Error('复制失败');
    await clipboard('write',data.getData('text/plain'));
    if(action==='cut'){valid();send('cut')}
    return;
  }
  try{
    const items=await navigator.clipboard.read();
    for(const item of items){
      if(item.types.includes('image/png')){
        const image=await item.getType('image/png');
        data.items.add(new File([image],'剪贴板.png',{type:image.type}));
      }else for(const type of ['text/plain','text/markdown','text/html']){
        if(item.types.includes(type))data.setData(type,await (await item.getType(type)).text());
      }
    }
  }catch{
    data.clearData();
    data.setData('text/plain',await clipboard('read'));
  }
  valid();send('paste');
}
