import type { MessageKey } from '../../../i18n/config.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { Embedded, settings as assetSettings } from '../attachments/attachment-ui.tsx';
import { group as assetGroup, viewer } from '../../../shared/attachment-formats.ts';
import { lazy, Suspense, useMemo } from 'react';
import { useMarkdown } from './MarkdownSettings.tsx';
import { maskMetadata } from '../../../shared/md-mask.ts';
import { extras } from './md-extras.ts';
import { outline, section } from './markdown.ts';
import { Toc } from '../knowledge/Toc.tsx';
import './markdown011.css';
const Diagram = lazy(() => import('./Diagram.tsx'));
const kinds: Record<string, string> = {
  NOTE: '注意',
  INFO: '信息',
  TIP: '技巧',
  IMPORTANT: '重要',
  WARNING: '警告',
  CAUTION: '谨慎',
  DANGER: '危险',
  SUCCESS: '成功',
  FAILURE: '失败',
  QUESTION: '问题',
  EXAMPLE: '示例',
  QUOTE: '引用',
  TODO: '待办',
  BUG: '缺陷',
};
function Include({ path, target, props }: { path: string; target: string; props: PreviewProps }) {
  const [body, show] = useState<{ text: string } | { status: MessageKey }>({ status: 'editor.loading' });
  useEffect(() => {
    let active = true;
    let version = 0;
    const read = () => {
      const request = ++version;
      return props.desktop
        .read(path)
        .then((n) => {
          if (!active || request !== version) return;
          if (!n) return show({ status: 'editor.noteNotFound' });
          const content = section(n.text, target);
          show(content ? { text: content } : { status: 'editor.sectionOrBlockNotFound' });
        })
        .catch(() => {
          if (active && request === version) show({ status: 'editor.cannotReadEmbeddedNote' });
        });
    };
    void read();
    const off = props.desktop.onIndexChanged((root) => {
      if (root === props.root) void read();
    });
    return () => {
      active = false;
      off();
    };
  }, [path, target, props.root, props.desktop]);
  return (
    <aside className="dt-embed">
      <button onClick={() => props.openWiki(path + (target ? '#' + target : ''))}>{path} ↗</button>
      <Preview {...props} note={path} text={'text' in body ? body.text : tr(body.status)} embedded />
    </aside>
  );
}
import { inspectImage } from '../attachments/image-tools.ts';
import { renderedCode } from './code-content.ts';
import { copyText } from './markdown-tools.ts';
import { protectTablePipes } from './table-pipes.ts';
import { analyzeLayout } from './markdown-layout.ts';
import { pictureGroups } from './picture-groups.ts';
import { readPicture, pictureStyle, wideImage, type Picture, type LayoutOptions } from './picture-format.ts';
import './picture-layout.css';
import { useEffect, useState, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import rehypeSlug from 'rehype-slug';
import type { BaseResult } from '../../../shared/bases.ts';
import type { DesktopApi, NoteChoice } from '../../../shared/contracts.ts';
import { remarkWikiLinks } from '../../../shared/markdown-knowledge.ts';
import { BaseCards } from '../bases/BaseCards.tsx';
import { BaseTable } from '../bases/BaseTable.tsx';
import { getCodeHighlightOptions } from './code-languages.ts';

const embedVisibleRows = 50;

function VaultImage({
  desktop,
  note,
  href,
  alt,
  picture,
  layout,
  title,
}: {
  picture: Picture;
  layout: LayoutOptions;
  title?: string;
  desktop: DesktopApi;
  note: string;
  href: string;
  alt: string;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const [wide, setWide] = useState(false);
  const caption = layout.showCaptions && (picture.caption ?? title);
  const [source, setSource] = useState<string | null>();
  useEffect(() => {
    const el = host.current!;
    let generation = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const stamp = ++generation;
        if (!entry.isIntersecting) {
          if (el.querySelector('img')) el.style.minHeight = el.offsetHeight + 'px';
          setSource(undefined);
          return;
        }
        void desktop
          .image(note, href)
          .then((data) => {
            if (stamp === generation) setSource(data);
          })
          .catch(() => {
            if (stamp === generation) setSource(null);
          });
      },
      { rootMargin: '320px' },
    );
    observer.observe(el);
    return () => {
      generation++;
      observer.disconnect();
    };
  }, [desktop, note, href]);
  return (
    <span ref={host} className="dt-read-picture" data-panorama={wide || undefined}>
      {source ? (
        <span className="dt-picture" style={pictureStyle(picture, layout, wide)}>
          <img
            onLoad={(e) => {
              const el = e.currentTarget;
              setWide(wideImage(el.naturalWidth, el.naturalHeight));
              if (host.current) host.current.style.minHeight = '';
            }}
            onClick={(e) => inspectImage(e.currentTarget)}
            style={{
              width:
                picture.width || (picture.placement ?? layout.imagePlacement) === 'full' ? '100%' : undefined,
            }}
            title={title}
            src={source}
            alt={alt}
            loading="lazy"
          />
          {caption && <span className="dt-picture-caption">{caption}</span>}
        </span>
      ) : (
        <span className="image-fallback">
          {source === undefined ? tr('files.readingImage') : tr('editor.imageUnavailable') + ' ' + alt}
        </span>
      )}
    </span>
  );
}

function EmbeddedBase({
  desktop,
  root,
  note,
  target,
  openNote,
}: {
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
    if (!root || !rawFile) {
      setError('当前未打开笔记库。');
      return;
    }
    let active = true;
    setResult(null);
    setError('');
    const basePath = rawFile.startsWith('./')
      ? (note.includes('/') ? note.slice(0, note.lastIndexOf('/') + 1) : '') + rawFile.slice(2)
      : rawFile;
    void desktop.readBaseView(root, basePath, viewName || 0).then(
      (data) => {
        if (active) setResult(data);
      },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : '无法加载内嵌数据库。');
      },
    );
    return () => {
      active = false;
    };
  }, [desktop, root, note, rawFile, viewName]);

  return (
    <div className="embedded-base" aria-label={tr('editor.embeddedBase') + ' ' + rawFile}>
      <div className="embedded-base-header">
        <strong>
          {rawFile}
          {viewName ? ' · ' + viewName : ''}
        </strong>
        <button type="button" className="button" onClick={() => openNote(rawFile)}>
          {tr('editor.openBase')}
        </button>
      </div>
      {error && (
        <p className="base-notice" role="alert">
          {uiMessage(error)}
        </p>
      )}
      {!error && !result && <p className="base-notice">{tr('editor.readingBase')}</p>}
      {result?.error && (
        <p className="base-notice" role="alert">
          {uiMessage(result.error)}
        </p>
      )}
      {result &&
        !result.error &&
        (result.rows.length ? (
          <div className="properties-scroll base-scroll">
            {result.viewType === 'cards' ? (
              <BaseCards result={result} visible={embedVisibleRows} open={async (p) => openNote(p)} />
            ) : (
              <BaseTable result={result} visible={embedVisibleRows} open={async (p) => openNote(p)} />
            )}
          </div>
        ) : (
          <p className="base-notice">{tr('database.noMatchingNotes')}</p>
        ))}
    </div>
  );
}

type PreviewProps = {
  embedded?: boolean;
  desktop: DesktopApi;
  root?: string;
  note: string;
  text: string;
  openNote: (href: string) => void;
  openWiki: (target: string) => void;
  resolveWiki: (target: string) => NoteChoice[];
};
export function Preview(props: PreviewProps) {
  const { desktop, root, note, openNote, openWiki, resolveWiki, embedded } = props;
  const [o] = useMarkdown();
  const layout = useMemo(() => {
    let value = maskMetadata(props.text, o.comments);
    if (o.wikiToc) value = value.replace(/^\[\[toc\]\]$/gim, '[TOC]');
    return analyzeLayout(protectTablePipes(value), o);
  }, [props.text, o.comments, o.wikiToc, o.imageColumns, o.imageShare, o.imagePlacement, o.compatibleLists]);
  const text = layout.text;
  const lineBreak = text.includes('\r\n') ? '\r\n' : '\n';
  const items = useMemo(() => outline(text), [text]);
  const [math, setMath] = useState<typeof import('./math-render.ts')>();
  const needsMath = o.math && text.includes('$');
  useEffect(() => {
    if (needsMath) void import('./math-render.ts').then(setMath);
  }, [needsMath]);
  const [highlightOptions, setHighlightOptions] = useState<Awaited<
    ReturnType<typeof getCodeHighlightOptions>
  > | null>(null);
  useEffect(() => {
    let active = true;
    void getCodeHighlightOptions().then((options) => {
      if (active) setHighlightOptions(options);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <article
      className="markdown-body dt-reader"
      data-density={o.paragraphSpacing}
      data-list-levels={o.listLevels}
      data-stack={o.stackImages}
    >
      <ReactMarkdown
        remarkRehypeOptions={{
          footnoteLabel: tr('editor.footnote'),
          footnoteBackLabel: () => tr('editor.backToNote'),
        }}
        remarkPlugins={[
          [remarkGfm, { singleTilde: false }],
          ...(needsMath && math ? [math.parse] : []),
          remarkWikiLinks,
          [extras, { o, items }],
        ]}
        rehypePlugins={[
          rehypeSlug,
          [pictureGroups, layout],
          ...(needsMath && math ? [math.render] : []),
          ...(highlightOptions
            ? [[rehypeHighlight, highlightOptions] as [typeof rehypeHighlight, typeof highlightOptions]]
            : []),
        ]}
        components={{
          p: ({ node, children }) => {
            if (node?.properties.dataToc) return <Toc items={items} />;
            if (
              node?.children.some(
                (n) =>
                  n.type === 'element' &&
                  (n.properties.dataEmbed || n.properties.dataBaseEmbed || n.properties.dataFootnoteRef),
              )
            )
              return <div>{children}</div>;
            return <p>{children}</p>;
          },
          blockquote: ({ node, children }) => {
            const k = String(node?.properties.dataCallout || '');
            if (!k) return <blockquote>{children}</blockquote>;
            const title = String(node?.properties.dataTitle || uiLabel(kinds[k] ?? k));
            return (
              <details className={'dt-callout ' + k} open={node?.properties.dataFold !== '-'}>
                <summary>{title}</summary>
                {children}
              </details>
            );
          },
          table: ({ children }) => (
            <div className="read-table">
              <table>{children}</table>
            </div>
          ),
          pre: ({ node, children }) => {
            const raw = text.slice(node?.position?.start.offset, node?.position?.end.offset);
            if (o.diagram && /^\s*(?:~{3,}|\x60{3,})mermaid\s*\r?\n/i.test(raw)) {
              const source = raw.split(/\r?\n/).slice(1);
              if (/^\s*(?:~{3,}|\x60{3,})\s*$/.test(source.at(-1) ?? '')) source.pop();
              return (
                <Suspense fallback={<pre>{children}</pre>}>
                  <Diagram source={source.join('\n')} />
                </Suspense>
              );
            }
            return (
              <div className="read-code">
                <button
                  className="code-copy"
                  onClick={(e) => {
                    void copyText(e.currentTarget, renderedCode(node, lineBreak));
                  }}
                >
                  {tr('editor.copyCode')}
                </button>
                <pre>{children}</pre>
              </div>
            );
          },
          img: ({ src, alt, node, title }) =>
            root &&
            typeof src === 'string' &&
            assetGroup(src) &&
            (viewer(src) !== 'image' || !assetSettings(root).images) ? (
              <Embedded root={root} note={note} href={src} open={openNote} />
            ) : (
              <VaultImage
                title={title ?? undefined}
                layout={o}
                picture={readPicture(text.slice(node?.position?.end.offset)).picture}
                key={note + ':' + src}
                desktop={desktop}
                note={note}
                href={typeof src === 'string' ? src : ''}
                alt={alt ?? ''}
              />
            ),
          a: ({ href, children, node, ...linkAttributes }) => {
            const embedBase = node?.properties.dataBaseEmbed;
            if (typeof embedBase === 'string') {
              return (
                <EmbeddedBase
                  desktop={desktop}
                  root={root}
                  note={note}
                  target={embedBase}
                  openNote={openNote}
                />
              );
            }
            const target = node?.properties.dataWikiTarget;
            if (typeof target === 'string') {
              const [filename, fragment = ''] = target.split('#');
              if (root && assetGroup(filename))
                return <Embedded root={root} note={note} href={filename} open={openNote} wiki />;
              const matches = resolveWiki(filename.replace(/\.md$/i, ''));
              if (node?.properties.dataEmbed === 'yes' && o.embed) {
                if (viewer(filename) === 'image')
                  return (
                    <VaultImage
                      desktop={desktop}
                      note={note}
                      href={filename}
                      alt={filename}
                      layout={o}
                      picture={{ width: Math.min(2000, Number(children)) || undefined, placement: 'left' }}
                    />
                  );
                if (
                  !embedded &&
                  matches.length === 1 &&
                  matches[0].path !== note &&
                  /\.md$/i.test(matches[0].path)
                )
                  return <Include props={props} path={matches[0].path} target={fragment} />;
              }
              const title =
                matches.length === 0
                  ? tr('editor.noteNotFound2') + ' ' + target
                  : matches.length > 1
                    ? tr('editor.multipleNotesNamed') + ' ' + target
                    : matches[0].path;
              return (
                <a
                  href="#"
                  title={title}
                  data-wiki-state={matches.length === 0 ? 'missing' : 'found'}
                  onClick={(event) => {
                    event.preventDefault();
                    openWiki(target);
                  }}
                >
                  {children}
                </a>
              );
            }
            if (root && href && !/^(?:[a-z]+:|\/|#)/i.test(href) && assetGroup(href))
              return <Embedded root={root} note={note} href={href} open={openNote} />;
            if (!href) return <span>{children}</span>;
            return (
              <a
                {...linkAttributes}
                href={href}
                onClick={(event) => {
                  event.preventDefault();
                  if (href.startsWith('#')) {
                    let id = href.slice(1);
                    try {
                      id = decodeURIComponent(id);
                    } catch {
                      return;
                    }
                    const anchor = event.currentTarget.closest('article')?.querySelector('#' + CSS.escape(id));
                    if (anchor) {
                      anchor.scrollIntoView({ block: 'start' });
                      return;
                    }
                  }
                  if (/^https?:\/\//i.test(href)) {
                    void desktop.openLink(href).catch(() => {});
                  } else {
                    openNote(href);
                  }
                }}
              >
                {children}
              </a>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </article>
  );
}
