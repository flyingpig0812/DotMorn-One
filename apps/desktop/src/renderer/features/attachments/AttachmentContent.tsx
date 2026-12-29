import { tr, uiMessage } from '../../../i18n/index.ts';
import { Decoration } from '@codemirror/view';
import { highlightCode, subscribeHighlightLoaded } from '../editor/code-languages.ts';
import { useEffect, useRef, useState, useMemo, type ReactNode } from 'react';
import { parse } from 'csv-parse/browser/esm/sync';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { extension } from '../../../shared/attachment-formats.ts';
import type { PreviewData } from '../../../shared/attachment-formats.ts';
import { addMerge, numberFormat, pageCell, pageSize, type Merges } from './excel-preview.ts';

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
type Sheet = { name: string; rows: string[][]; span?: Merges };
function workbook(parts: Record<string, Uint8Array>): Sheet[] {
  const strings = parts['xl/sharedStrings.xml']
    ? nodes(xml(parts['xl/sharedStrings.xml']), 'si').map((e) => e.textContent)
    : [];
  const book = parts['xl/workbook.xml'] && xml(parts['xl/workbook.xml']);
  const tabs = book ? nodes(book, 'sheet') : [];
  const date1904 = !!book && /^(1|true)$/i.test(nodes(book, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const names = tabs.map((e) => e.getAttribute('name'));
  const rels = parts['xl/_rels/workbook.xml.rels'];
  const links = new Map(
    (rels ? nodes(xml(rels), 'Relationship') : []).map((e) => [e.getAttribute('Id'), e.getAttribute('Target')]),
  );
  const ordered = tabs
    .map((t) => links.get(t.getAttribute('r:id')))
    .map((p) => (p?.startsWith('/') ? p.slice(1) : 'xl/' + p));
  const styles = parts['xl/styles.xml'] && xml(parts['xl/styles.xml']);
  const custom = new Map((styles ? nodes(styles, 'numFmt') : []).map((e) =>
    [Number(e.getAttribute('numFmtId')), e.getAttribute('formatCode') ?? ''] as const,
  ));
  const formats = styles ? Array.from(nodes(styles, 'cellXfs')[0]?.children ?? [], (e) => {
    const id = Number(e.getAttribute('numFmtId'));
    return numberFormat(id, custom.get(id), date1904);
  }) : [];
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
      span: Merges = new Map();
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
                : v && fmt && (!type || type === 'n') && Number.isFinite(+v)
                  ? fmt(+v)
                  : v || (nodes(cell, 'f').length ? tr('files.noCachedResult') : '');
      }
    }
    for (const m of nodes(doc, 'mergeCell')) {
      const [a, b] = (m.getAttribute('ref') || '').split(':');
      if (!a || !b) continue;
      addMerge(span, rows, +a.replace(/\D/g, '') - 1, col(a), +b.replace(/\D/g, '') - 1, col(b));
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
    sheet.rows.reduce((n, row) => Math.max(n, row.length), 0),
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
          placeholder={tr('files.searchTable')}
          value={q}
          onChange={(e) => {
            query(e.target.value);
            go(0);
          }}
        />
        {list.length} {tr('files.rowsPage')} {page + 1} {tr('files.pages')}
        <button disabled={!page} onClick={() => go(page - 1)}>
          {tr('files.previousPage')}
        </button>
        <button disabled={(page + 1) * pageSize >= list.length} onClick={() => go(page + 1)}>
          {tr('files.nextPage')}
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
            {list.slice(page * pageSize, (page + 1) * pageSize).map(({ y }) => (
              <tr key={y}>
                <th>{y + 1}</th>
                {cols.map((x) => {
                  const cell = pageCell(sheet.rows, sheet.span, y, x, !!q);
                  return !cell ? null : (
                    <td
                      key={x}
                      rowSpan={cell.rowSpan}
                      colSpan={cell.colSpan}
                      title={tr('files.doubleClickToCopy')}
                      onDoubleClick={() => void navigator.clipboard.writeText(cell.value)}
                    >
                      {cell.value}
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
export function Contents({ d, p }: { d: PreviewData; p: string }) {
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
      if (ext === 'zip') return <pre>{d.entries?.join('\n') || tr('files.emptyFolder')}</pre>;
      if (!raw && ['csv', 'tsv'].includes(ext)) {
        const rows = parse(text, {
          delimiter: ext === 'csv' ? ',' : '\t',
          relax_column_count: true,
          bom: true,
          to: 10001,
        }) as string[][];
        if (rows.length > 10000 || rows.some((row) => row.length > 256))
          return <p>{tr('files.over10000RowsOr256Columns')}</p>;
        return <Grid sheets={[{ name: ext.toUpperCase(), rows }]} />;
      }
      return <Code value={formatted || text} ext={ext} />;
    } catch (e) {
      return <p>{tr('files.previewFailed')} {String(e)}</p>;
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
          {['csv', 'tsv'].includes(ext) && <button onClick={() => toggle(!raw)}>{raw ? tr('files.table') : tr('files.source')}</button>}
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
              {formatted ? tr('files.original') : tr('files.formattedPreview')}
            </button>
          )}
          <button onClick={() => void navigator.clipboard.writeText(formatted || text)}>{tr('files.copyAll')}</button>
          {uiMessage(error)}
        </div>
      )}
      {content}
    </>
  );
}
