import {cleanLayout,initialLayout,controls} from '../shared/preferences.ts';
import {useLocal} from './local.ts';
import {useLayoutEffect,useRef,useState} from 'react';
import {Ellipsis} from 'lucide-react';
import {Popup} from './Popup.tsx';
import {tableActions,type TableAction} from './markdown-tools.ts';
import type { LucideIcon } from 'lucide-react';
import { Bold, Code2, FileCode2, Heading2, Heading3, Italic, Link, List, ListOrdered,
  Minus, Quote, Redo2, SquareCheck, Strikethrough, Table2, Undo2 } from 'lucide-react';
import type { FormatAction } from './editor-format.ts';

type Control = { label: string; action: FormatAction; icon: LucideIcon };
const history: Control[] = [
  { label: '撤销', action: 'undo', icon: Undo2 },
  { label: '重做', action: 'redo', icon: Redo2 },
];
const inline: Control[] = [
  { label: '加粗', action: 'bold', icon: Bold },
  { label: '斜体', action: 'italic', icon: Italic },
  { label: '删除线', action: 'strike', icon: Strikethrough },
  { label: '行内代码', action: 'inline-code', icon: Code2 },
];
const blocks: Control[] = [
  { label: '引用', action: 'quote', icon: Quote },
  { label: '无序列表', action: 'bullet', icon: List },
  { label: '有序列表', action: 'number', icon: ListOrdered },
  { label: '任务框', action: 'task', icon: SquareCheck },
];
const insert: Control[] = [
  { label: '插入链接', action: 'link', icon: Link },
  { label: '插入代码块', action: 'code-block', icon: FileCode2 },
  { label: '插入表格', action: 'table', icon: Table2 },
  { label: '插入分隔线', action: 'rule', icon: Minus },
];

export function EditorToolbar({ disabled, act }: { disabled: boolean; act: (action: FormatAction) => void }) {
  const bar=useRef<HTMLDivElement>(null);
  const [width,measure]=useState(0);
  const [menu,show]=useState<{x:number;y:number;owner:Document}>();
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>measure(entry.contentRect.width));
    observer.observe(bar.current!);return ()=>observer.disconnect();
  },[]);
  const [settings]=useLocal("appearance",initialLayout);
  const layout=cleanLayout(settings);
  const custom=!!layout.omit.length||controls.some((name,i)=>layout.tools[i]!==name);
  const compact=custom||width<696;
  const defaults:Control[]=[...history,{label:'二级标题',action:{heading:2},icon:Heading2},
    inline[0],inline[1],inline[3],blocks[1],blocks[3],insert[1],insert[0],insert[2],
    {label:'三级标题',action:{heading:3},icon:Heading3},inline[2],blocks[0],blocks[2],insert[3]];
  const priority=custom?layout.tools.map(t=>defaults.find(c=>c.label===t)!).filter(Boolean).sort((a,b)=>Number(layout.omit.includes(a.label))-Number(layout.omit.includes(b.label))):defaults;
  const count=Math.min(priority.length-layout.omit.length,Math.max(0,Math.floor((width-47)/30)));
  function button({ label, action, icon: Icon }: Control) {
    return <button className="icon-button" type="button" key={label} disabled={disabled}
      aria-label={label} title={label} onMouseDown={(event) => event.preventDefault()}
      onClick={() => act(action)}><Icon size={16} aria-hidden="true" /></button>;
  }
  return <div ref={bar} className="editor-toolbar" role="toolbar" aria-label="Markdown 编辑工具条">
    {compact?<>
      <div className="format-group">{priority.slice(0,count).map(button)}</div>
      <button disabled={disabled} className="icon-button format-more" title="更多编辑操作" aria-label="更多编辑操作"
        aria-haspopup="menu" aria-expanded={!!menu} onMouseDown={e=>e.preventDefault()} onClick={e=>{
          const box=e.currentTarget.getBoundingClientRect();show({x:box.right-202,y:box.bottom,owner:e.currentTarget.ownerDocument});
        }}><Ellipsis size={16}/></button>
      {menu&&<Popup {...menu} title="更多编辑操作" dismiss={()=>show(undefined)}>
        {priority.slice(count).map(({label,action,icon:Icon})=><button key={label} role="menuitem" onClick={()=>act(action)}><Icon/>{label}</button>)}
        <hr/>{[1,2,3,4,5,6].map(heading=><button key={heading} role="menuitem" onClick={()=>act({heading})}>H{heading} 标题</button>)}
        <hr/>{tableActions.map(table=><button role="menuitem" key={table} onClick={()=>act({table})}>{table}</button>)}
      </Popup>}
    </>:<>
    <div className="format-group">{history.map(button)}</div>
    <div className="format-group">
      {button({ label: '二级标题', action: { heading: 2 }, icon: Heading2 })}
      {button({ label: '三级标题', action: { heading: 3 }, icon: Heading3 })}
      <select aria-label="标题级别" title="标题级别" disabled={disabled} value=""
        onChange={(event) => act({ heading: Number(event.target.value) })}>
        <option value="" disabled>标题</option>
        {[1, 2, 3, 4, 5, 6].map((level) => <option key={level} value={level}>H{level} 标题</option>)}
      </select>
    </div>
    {[inline, blocks, insert].map((group) =>
      <div className="format-group" key={group[0].label}>{group.map(button)}</div>)}
    <select value="" aria-label="表格操作" title="表格操作" disabled={disabled} onChange={e=>act({table:e.target.value as TableAction})}>
      <option value="" disabled>表格</option>{tableActions.map(t=><option key={t}>{t}</option>)}
    </select></>}
  </div>;
}
