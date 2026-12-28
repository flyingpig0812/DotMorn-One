import { platform as hostPlatform } from '../../../platform/index.ts';
import { Decoration } from '@codemirror/view';
import { highlightCode, subscribeHighlightLoaded } from '../editor/code-languages.ts';
import { useEffect, useRef, useState, useMemo, type ReactNode } from 'react';
import { parse } from 'csv-parse/browser/esm/sync';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { bytes, extension, restricted, viewer } from '../../../shared/attachment-formats.ts';
import type { PreviewData } from '../../../shared/attachment-formats.ts';
import { encoded, external, FileIcon, Player, settings } from './attachment-ui.tsx';

function xml(b?: Uint8Array) {
  const text = new TextDecoder().decode(b);
  if (!b || /<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('缺少文档内容或包含不支持的 XML');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror') || doc.getElementsByTagName('*').length > 120000)
    throw Error('文档结构过大或无效');
  return doc;
}
const nodes = (e: Element | Document, tag: string) => Array.from(e.getElementsByTagNameNS('*', tag));
function word(parts: Record<string, Uint8Array>) {
  const doc = xml(parts['word/document.xml']),
    body = nodes(doc, 'body')[0];
  if (!body) throw Error('无效的 Word 正文');
  const rel = parts['word/_rels/document.xml.rels'];
  const map = new Map(
    (rel ? nodes(xml(rel), 'Relationship') : []).map((e) => [
      e.getAttribute('Id'),
      'word/' + e.getAttribute('Target'),
    ]),
  );
  const images = new Map<string, string>();
  for (const [name, raw] of Object.entries(parts))
    if (name.startsWith('word/media/')) {
      let data = '';
      for (let i = 0; i < raw.length; i += 8192) data += String.fromCharCode(...raw.subarray(i, i + 8192));
      images.set(name, 'data:image/' + (name.endsWith('png') ? 'png' : 'jpeg') + ';base64,' + btoa(data));
    }
  let elements = 0;
  function render(e: Element, i: number, depth = 0): ReactNode {
    if (++elements > 30000 || depth > 48) throw Error('文档层级过多');
    const children = () => Array.from(e.children).map((x, n) => render(x, n, depth + 1));
    switch (e.localName) {
      case 'p': {
        const style = nodes(e, 'pStyle')[0]?.getAttribute('w:val') || '',
          align = nodes(e, 'jc')[0]?.getAttribute('w:val');
        return (
          <p
            key={i}
            style={{
              textAlign: align === 'center' || align === 'right' ? align : 'left',
              fontWeight: /heading|title/i.test(style) ? 700 : 400,
              fontSize: /heading|title/i.test(style) ? '1.3em' : '1em',
            }}
          >
            {nodes(e, 'numPr').length ? '• ' : ''}
            {children()}
          </p>
        );
      }
      case 'r':
        return (
          <span
            key={i}
            style={{
              fontWeight: nodes(e, 'b').length ? 'bold' : undefined,
              fontStyle: nodes(e, 'i').length ? 'italic' : undefined,
              textDecoration: nodes(e, 'u').length ? 'underline' : undefined,
            }}
          >
            {children()}
          </span>
        );
      case 't':
        return e.textContent;
      case 'br':
        return <br key={i} />;
      case 'tab':
        return '    ';
      case 'tbl':
        return (
          <table key={i}>
            <tbody>{children()}</tbody>
          </table>
        );
      case 'tr':
        return <tr key={i}>{children()}</tr>;
      case 'tc':
        return <td key={i}>{children()}</td>;
      case 'drawing': {
        const src = images.get(map.get(nodes(e, 'blip')[0]?.getAttribute('r:embed') || '') || '');
        return src ? <img key={i} src={src} /> : null;
      }
      default:
        return children();
    }
  }
  return render(body, 0);
}
type Sheet = { name: string; rows: string[][]; span?: Map<string, [number, number]> };
function workbook(parts: Record<string, Uint8Array>): Sheet[] {
  const strings = parts['xl/sharedStrings.xml']
    ? nodes(xml(parts['xl/sharedStrings.xml']), 'si').map((e) => e.textContent)
    : [];
  const tabs = parts['xl/workbook.xml'] ? nodes(xml(parts['xl/workbook.xml']), 'sheet') : [];
  const names = tabs.map((e) => e.getAttribute('name'));
  const rels = parts['xl/_rels/workbook.xml.rels'];
  const links = new Map(
    (rels ? nodes(xml(rels), 'Relationship') : []).map((e) => [e.getAttribute('Id'), e.getAttribute('Target')]),
  );
  const ordered = tabs
    .map((t) => links.get(t.getAttribute('r:id')))
    .map((p) => (p?.startsWith('/') ? p.slice(1) : 'xl/' + p));
  const formats = parts['xl/styles.xml']
    ? Array.from(nodes(xml(parts['xl/styles.xml']), 'cellXfs')[0]?.children || []).map((e) =>
        Number(e.getAttribute('numFmtId')),
      )
    : [];
  const col = (ref: string) =>
    [...(ref.match(/^[A-Z]+/)?.[0] || 'A')].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1;
  const files =
    ordered.length && ordered.every((p) => Object.hasOwn(parts, p))
      ? ordered
      : Object.keys(parts)
          .filter((k) => k.startsWith('xl/worksheets/'))
          .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!files.length) throw Error('未找到工作表');
  return files.map((name, i) => {
    const doc = xml(parts[name]),
      rows: string[][] = [],
      span = new Map<string, [number, number]>();
    for (const row of nodes(doc, 'row')) {
      const y = Number(row.getAttribute('r') || rows.length + 1) - 1;
      if (y >= 10000) throw Error('工作表超过 10000 行');
      const cells = (rows[y] = [] as string[]);
      for (const cell of nodes(row, 'c')) {
        const x = col(cell.getAttribute('r') || 'A');
        if (x > 255) throw Error('工作表超过 256 列');
        const type = cell.getAttribute('t'),
          v = nodes(cell, 'v')[0]?.textContent ?? '',
          fmt = formats[Number(cell.getAttribute('s'))];
        cells[x] =
          type === 's'
            ? strings[Number(v)] || ''
            : type === 'inlineStr'
              ? cell.textContent
              : type === 'b'
                ? v === '1'
                  ? 'TRUE'
                  : 'FALSE'
                : v && fmt >= 14 && fmt <= 22 && +v > 0 && +v < 2958466
                  ? new Date((+v - 25569) * 86400000).toISOString().slice(0, 10)
                  : v && [9, 10].includes(fmt)
                    ? (+v * 100).toFixed(fmt === 9 ? 0 : 2) + '%'
                    : v || (nodes(cell, 'f').length ? '[无缓存结果]' : '');
      }
    }
    for (const m of nodes(doc, 'mergeCell')) {
      const [a, b] = (m.getAttribute('ref') || '').split(':');
      if (!a || !b) continue;
      const y = +a.replace(/\D/g, '') - 1,
        x = col(a),
        h = +b.replace(/\D/g, '') - y,
        w = col(b) - x + 1;
      if (h * w > 2000 || h < 1 || w < 1 || span.size > 30000) continue;
      for (let r = 0; r < h; r++)
        for (let c = 0; c < w; c++) span.set(r + y + ',' + (c + x), r || c ? [0, 0] : [h, w]);
    }
    return { name: names[i] || name, rows: Array.from(rows, (r) => r || []), span };
  });
}
function Grid({ sheets }: { sheets: Sheet[] }) {
  const [i, select] = useState(0),
    [q, query] = useState(''),
    [page, go] = useState(0);
  const sheet = sheets[i] || sheets[0];
  if (!sheet) return null;
  const list = sheet.rows
    .map((row, y) => ({ row, y }))
    .filter((x) => !q || x.row.join(' ').toLowerCase().includes(q.toLowerCase()));
  const width = Math.min(
    256,
    list.reduce((n, x) => Math.max(n, x.row.length), 0),
  );
  const cols = Array.from({ length: width }, (_, x) => x);
  return (
    <>
      <div className="dt-row">
        {sheets.map((x, j) => (
          <button
            key={j}
            aria-pressed={i === j}
            onClick={() => {
              select(j);
              go(0);
            }}
          >
            {x.name}
          </button>
        ))}
        <input
          className="dt-input"
          placeholder="搜索表格"
          value={q}
          onChange={(e) => {
            query(e.target.value);
            go(0);
          }}
        />
        {list.length} 行 · 第 {page + 1} 页
        <button disabled={!page} onClick={() => go(page - 1)}>
          上一页
        </button>
        <button disabled={(page + 1) * 100 >= list.length} onClick={() => go(page + 1)}>
          下一页
        </button>
      </div>
      <div className="att-grid">
        <table>
          <thead>
            <tr>
              <th>#</th>
              {cols.map((x) => (
                <th key={x}>
                  {x >= 26 ? String.fromCharCode(64 + Math.floor(x / 26)) : ''}
                  {String.fromCharCode(65 + (x % 26))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice(page * 100, page * 100 + 100).map(({ row, y }) => (
              <tr key={y}>
                <th>{y + 1}</th>
                {cols.map((x) => {
                  const pair = q ? undefined : sheet.span?.get(y + ',' + x);
                  return pair?.[0] === 0 ? null : (
                    <td
                      key={x}
                      rowSpan={pair?.[0]}
                      colSpan={pair?.[1]}
                      title="双击复制"
                      onDoubleClick={() => void navigator.clipboard.writeText(row[x] || '')}
                    >
                      {row[x]}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Code({ value, ext }: { value: string; ext: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [version, refresh] = useState(0);
  useEffect(() => subscribeHighlightLoaded(() => refresh((n) => n + 1)), []);
  useEffect(() => {
    const source = value.replace(/\r\n?/g, '\n');
    const ranges: ReturnType<Decoration['range']>[] = [];
    let offset = 0;
    type N = NonNullable<ReturnType<typeof highlightCode>>['children'][number];
    function visit(n: N, cls = '') {
      if (n.type === 'text') {
        if (cls && n.value.length)
          ranges.push(Decoration.mark({ class: cls }).range(offset, offset + n.value.length));
        offset += n.value.length;
      } else if (n.type === 'element')
        for (const child of n.children) visit(child, cls + ' ' + [n.properties.className].flat().join(' '));
    }
    try {
      if (source.length <= 24000) highlightCode(ext, source)?.children.forEach((n) => visit(n));
    } catch {
      ranges.length = 0;
    }
    const view = new EditorView({
      parent: ref.current!,
      doc: source,
      extensions: [
        basicSetup,
        EditorView.decorations.of(Decoration.set(offset === source.length ? ranges : [])),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.lineWrapping,
      ],
    });
    return () => view.destroy();
  }, [value, ext, version]);
  return <div className="att-code" ref={ref} />;
}
function Contents({ d, p }: { d: PreviewData; p: string }) {
  const [encoding, decode] = useState('utf-8'),
    [raw, toggle] = useState(false),
    [formatted, set] = useState(''),
    [error, fail] = useState('');
  const ext = extension(p),
    text = useMemo(() => new TextDecoder(encoding).decode(d.body), [encoding, d]);
  const content = useMemo(() => {
    try {
      if (ext === 'docx') return <article>{word(d.parts!)}</article>;
      if (ext === 'xlsx') return <Grid sheets={workbook(d.parts!)} />;
      if (ext === 'zip') return <pre>{d.entries?.join('\n') || '空目录'}</pre>;
      if (!raw && ['csv', 'tsv'].includes(ext)) {
        const rows = parse(text, {
          delimiter: ext === 'csv' ? ',' : '\t',
          relax_column_count: true,
          bom: true,
          to: 10001,
        }) as string[][];
        if (rows.length > 10000 || rows.some((row) => row.length > 256))
          return <p>表格超过 10000 行或 256 列，请切换源码。</p>;
        return <Grid sheets={[{ name: ext.toUpperCase(), rows }]} />;
      }
      return <Code value={formatted || text} ext={ext} />;
    } catch (e) {
      return <p>预览失败 · {String(e)}</p>;
    }
  }, [d, ext, text, raw, formatted]);
  return (
    <>
      {d.body && (
        <div className="dt-row">
          {['utf-8', 'gb18030', 'utf-16le'].map((x) => (
            <button
              key={x}
              aria-pressed={encoding === x}
              onClick={() => {
                decode(x);
                set('');
              }}
            >
              {x}
            </button>
          ))}
          {['csv', 'tsv'].includes(ext) && <button onClick={() => toggle(!raw)}>{raw ? '表格' : '源码'}</button>}
          {['json', 'sql'].includes(ext) && (
            <button
              onClick={async () => {
                try {
                  fail('');
                  set(
                    formatted
                      ? ''
                      : ext === 'json'
                        ? JSON.stringify(JSON.parse(text), null, 2)
                        : (await import('sql-formatter')).format(text),
                  );
                } catch {
                  fail('无法格式化');
                }
              }}
            >
              {formatted ? '原文' : '格式化预览'}
            </button>
          )}
          <button onClick={() => void navigator.clipboard.writeText(formatted || text)}>复制全部</button>
          {error}
        </div>
      )}
      {content}
    </>
  );
}
export default function AttachmentViewer({ root, path }: { root: string; path: string }) {
  const [p, choose] = useState(path),
    [d, load] = useState<PreviewData>(),
    [err, fail] = useState(''),
    [src, image] = useState(''),
    [zoom, scale] = useState(0),
    [angle, rotate] = useState(0),
    [files, list] = useState<string[]>([]),
    [refs, show] = useState<string[]>([]);
  const host = useRef<HTMLElement>(null),
    k = viewer(p),
    api = hostPlatform.desktop;
  const safe = (job: Promise<unknown>) => void job.catch((e) => fail(e.message));
  useEffect(() => {
    let alive = true;
    load(undefined);
    image('');
    scale(0);
    rotate(0);
    fail('');
    show([]);
    safe(
      (async () => {
        const data = await api.assetView(root, p);
        if (!alive) return;
        load(data);
        if (k === 'image') {
          const url = await api.image('root.md', encoded(p));
          if (!alive) return;
          if (!url) throw Error('图片过大、内容受限或无法解码');
          image(url);
          const all = await api.catalog(root, false);
          if (alive) list(all.files.filter((f) => viewer(f.path) === 'image').map((f) => f.path));
        }
      })(),
    );
    return () => {
      alive = false;
    };
  }, [root, p]);
  const active = files.indexOf(p);
  return (
    <section ref={host} className="dt-page att-view">
      <div className="dt-row">
        <FileIcon path={p} />
        <strong>{p}</strong>
        {d && bytes(d.size)}
        {!restricted(p) && <button onClick={() => safe(external(root, p))}>外部打开</button>}
        <button onClick={() => safe(api.fileTool(root, p, 'reveal'))}>定位</button>
        <button onClick={() => safe(api.assetSave(root, p))}>另存为</button>
        <button onClick={() => safe(navigator.clipboard.writeText(p))}>复制路径</button>
        <button onClick={() => safe(navigator.clipboard.writeText(p.split('/').pop()!))}>复制文件名</button>
        <button
          onClick={() => safe(navigator.clipboard.writeText('[' + p.split('/').pop() + '](' + encoded(p) + ')'))}
        >
          复制链接
        </button>
        <button
          onClick={() =>
            safe(
              api
                .catalog(root, true)
                .then((c) =>
                  show(c.files.find((f) => f.path === p)?.refs.map((r) => r.file + ' · ' + r.line) || []),
                ),
            )
          }
        >
          查看引用
        </button>
      </div>
      {refs.map((r, i) => (
        <p key={i}>{r}</p>
      ))}
      {err && <p role="alert">{err}</p>}
      {d && (
        <span key={p} style={{ display: 'contents' }}>
          {k === 'external' ? (
            <p>此格式不支持内置预览。可定位文件或使用系统程序打开。</p>
          ) : d.url ? (
            <Player url={d.url} size={d.size} video={k === 'video'} />
          ) : k === 'image' ? (
            <>
              <div className="dt-row">
                {[-1, 1].map((n) => (
                  <button
                    key={n}
                    disabled={files.length < 2}
                    onClick={() => choose(files[(active + n + files.length) % files.length])}
                  >
                    {n < 0 ? '上一张' : '下一张'}
                  </button>
                ))}
                <button onClick={() => scale(0)}>适应窗口</button>
                <button onClick={() => scale(1)}>原始大小</button>
                <button onClick={() => scale(Math.max(0.1, (zoom || 1) - 0.2))}>缩小</button>
                <button onClick={() => scale(Math.min(8, (zoom || 1) + 0.2))}>放大</button>
                <button onClick={() => rotate(angle + 90)}>旋转</button>
                <button
                  onClick={() =>
                    safe(
                      document.fullscreenElement ? document.exitFullscreen() : host.current!.requestFullscreen(),
                    )
                  }
                >
                  全屏
                </button>
                <button
                  onClick={() =>
                    safe(
                      (async () => {
                        const el = host.current!.querySelector('img')!,
                          c = document.createElement('canvas');
                        c.width = el.naturalWidth;
                        c.height = el.naturalHeight;
                        c.getContext('2d')!.drawImage(el, 0, 0);
                        const blob = await new Promise<Blob>((ok, no) =>
                          c.toBlob((b) => (b ? ok(b) : no(Error('复制失败')))),
                        );
                        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                      })(),
                    )
                  }
                >
                  复制图片
                </button>
              </div>
              <div
                className="att-photo"
                onWheel={(e) => scale(Math.min(8, Math.max(0.1, (zoom || 1) - Math.sign(e.deltaY) * 0.1)))}
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    e.currentTarget.scrollBy(-e.movementX, -e.movementY);
                }}
              >
                {src && (
                  <img
                    draggable={false}
                    src={src}
                    alt={p}
                    onLoad={(e) =>
                      (e.currentTarget.title =
                        e.currentTarget.naturalWidth + ' × ' + e.currentTarget.naturalHeight)
                    }
                    style={{
                      maxWidth: zoom ? 'none' : '100%',
                      maxHeight: zoom ? 'none' : '100%',
                      transform: 'rotate(' + angle + 'deg) scale(' + (zoom || 1) + ')',
                    }}
                  />
                )}
              </div>
            </>
          ) : (
            <Contents d={d} p={p} />
          )}
        </span>
      )}
    </section>
  );
}
