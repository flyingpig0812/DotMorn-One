import {inspectImage} from './image-tools.ts';
import {widthTag, copyText} from './markdown-tools.ts';
import { useEffect, useState,useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import rehypeSlug from 'rehype-slug';
import type { BaseResult } from '../shared/bases.ts';
import type { DesktopApi, NoteChoice } from '../shared/contracts.ts';
import { remarkWikiLinks } from '../shared/markdown-knowledge.ts';
import { BaseCards } from './BaseCards.tsx';
import { BaseTable } from './BaseTable.tsx';
import { getCodeHighlightOptions } from './code-languages.ts';

const embedVisibleRows = 50;

function VaultImage({ desktop, note, href, alt, width,align, title }: {
  width?:number;align?:string; title?:string;
  desktop: DesktopApi;
  note: string;
  href: string;
  alt: string;
}) {
  const host=useRef<HTMLSpanElement>(null);
  const [source,setSource]=useState<string|null>();
  useEffect(()=>{
    const el=host.current!;
    let generation=0;
    const observer=new IntersectionObserver(([entry])=>{
      const stamp=++generation;
      if(!entry.isIntersecting){setSource(undefined);return}
      void desktop.image(note,href).then(data=>{if(stamp===generation)setSource(data)}).catch(()=>{if(stamp===generation)setSource(null)});
    },{rootMargin:'320px'});
    observer.observe(el);
    return ()=>{generation++;observer.disconnect()};
  },[desktop,note,href]);
  return <span ref={host} style={{display:'inline-block',maxWidth:'100%',width:align?'100%':undefined,minHeight:'1em'}}>
   {source?<img onLoad={e=>{if(host.current)host.current.style.minHeight=e.currentTarget.offsetHeight+'px'}} onClick={e=>inspectImage(e.currentTarget)} style={{width,display:align?'block':undefined,marginInline:align==='center'?'auto':align==='right'?'auto 0':undefined,cursor:'zoom-in'}} title={title} src={source} alt={alt} loading="lazy"/>:
    <span className="image-fallback">{source===undefined?'正在读取图片…':'图片不可用 '+alt}</span>}
  </span>
}

function EmbeddedBase({ desktop, root, note, target, openNote }: {
  desktop: DesktopApi;
  root?: string;
  note: string;
  target: string;
  openNote: (href: string) => void;
}) {
  const [result, setResult] = useState<BaseResult | null>(null);
  const [error, setError] = useState('');
  const hashIndex = target.indexOf('#');
  const rawFile = (hashIndex >= 0 ? target.slice(0, hashIndex) : target).trim();
  const viewName = hashIndex >= 0 ? target.slice(hashIndex + 1).trim() : '';

  useEffect(() => {
    if (!root || !rawFile) { setError('当前未打开笔记库。'); return; }
    let active = true;
    setResult(null);
    setError('');
    const basePath = rawFile.startsWith('./')
      ? (note.includes('/') ? note.slice(0, note.lastIndexOf('/') + 1) : '') + rawFile.slice(2)
      : rawFile;
    void desktop.readBaseView(root, basePath, viewName || 0).then(
      (data) => { if (active) setResult(data); },
      (reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : '无法加载内嵌数据库。'); },
    );
    return () => { active = false; };
  }, [desktop, root, note, rawFile, viewName]);

  return <div className="embedded-base" aria-label={'内嵌数据库 ' + rawFile}>
    <div className="embedded-base-header">
      <strong>{rawFile}{viewName ? ' · ' + viewName : ''}</strong>
      <button type="button" className="button" onClick={() => openNote(rawFile)}>打开数据库</button>
    </div>
    {error && <p className="base-notice" role="alert">{error}</p>}
    {!error && !result && <p className="base-notice">正在读取数据库…</p>}
    {result?.error && <p className="base-notice" role="alert">{result.error}</p>}
    {result && !result.error && (result.rows.length ? <div className="properties-scroll base-scroll">
      {result.viewType === 'cards'
        ? <BaseCards result={result} visible={embedVisibleRows} open={async (p) => openNote(p)} />
        : <BaseTable result={result} visible={embedVisibleRows} open={async (p) => openNote(p)} />}
    </div> : <p className="base-notice">没有符合条件的笔记。</p>)}
  </div>;
}

export function Preview({ desktop, root, note, text, openNote, openWiki, resolveWiki }: {
  desktop: DesktopApi;
  root?: string;
  note: string;
  text: string;
  openNote: (href: string) => void;
  openWiki: (target: string) => void;
  resolveWiki: (target: string) => NoteChoice[];
}) {
  const [highlightOptions, setHighlightOptions] = useState<Awaited<ReturnType<typeof getCodeHighlightOptions>> | null>(null);
  useEffect(() => {
    let active = true;
    void getCodeHighlightOptions().then((options) => {
      if (active) setHighlightOptions(options);
    });
    return () => { active = false; };
  }, []);

  return <article className="markdown-body">
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkWikiLinks]}
      rehypePlugins={highlightOptions ? [rehypeSlug, [rehypeHighlight, highlightOptions]] : [rehypeSlug]}
      components={{
        table: ({children}) => <div className="read-table"><table>{children}</table></div>,
        pre: ({node,children}) => <div className="read-code">
          <button className="code-copy" onClick={e=>{
            const raw=text.slice(node?.position?.start.offset,node?.position?.end.offset);
            const code=/^(?:~{3,}|`{3,})/.test(raw)?raw.replace(/^[^\n]*\n/,'').replace(/(?:^|\r?\n)\s{0,3}(?:~{3,}|`{3,})[ \t]*$/,'')
              : e.currentTarget.nextElementSibling?.textContent?.replace(/\n$/,'')??'';
            void copyText(e.currentTarget,code);
          }}>复制代码</button><pre>{children}</pre></div>,
        img: ({ src, alt, node, title }) => <VaultImage title={title??undefined}
          align={widthTag.exec(text.slice(node?.position?.end.offset))?.[2]} width={Number(widthTag.exec(text.slice(node?.position?.end.offset))?.[1])||undefined} key={note + ':' + src} desktop={desktop} note={note}
          href={typeof src === 'string' ? src : ''} alt={alt ?? ''} />,
        a: ({ href, children, node }) => {
          const embedBase = node?.properties.dataBaseEmbed;
          if (typeof embedBase === 'string') {
            return <EmbeddedBase desktop={desktop} root={root} note={note} target={embedBase} openNote={openNote} />;
          }
          const target = node?.properties.dataWikiTarget;
          if (typeof target === 'string') {
            const matches = resolveWiki(target);
            const title = matches.length === 0 ? '找不到笔记：' + target
              : matches.length > 1 ? '存在同名笔记：' + target : matches[0].path;
            return <a href="#" title={title} data-wiki-state={matches.length === 0 ? 'missing' : 'found'}
              onClick={(event) => { event.preventDefault(); openWiki(target); }}>{children}</a>;
          }
          if (!href) return <span>{children}</span>;
          return <a href={href} onClick={(event) => {
            event.preventDefault();
            if (/^https?:\/\//i.test(href)) {
              void desktop.openLink(href).catch(() => {});
            } else {
              openNote(href);
            }
          }}>{children}</a>;
        },
      }}
    >{text}</ReactMarkdown>
  </article>;
}
