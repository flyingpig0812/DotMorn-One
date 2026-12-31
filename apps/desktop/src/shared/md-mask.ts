import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { visit } from 'unist-util-visit';

export type SourceSpan = { from: number; to: number };
const blocks = unified().use(remarkParse);

export function escapedAt(source: string, at: number) {
  let count = 0;
  while (at > 0 && source[--at] === '\\') count++;
  return count % 2 === 1;
}

// Ranges use original UTF-16 offsets. Never let a literal percent sign in code
// open a comment that consumes a later paragraph, including across quote/list boundaries.
export function metadataSpans(source: string, comments = true, yaml = true): SourceSpan[] {
  const hidden: SourceSpan[] = [];
  const header = yaml && /^\ufeff?---[ \t]*\r?\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?=\r?\n|$)/.exec(source);
  if (header) hidden.push({ from: source.startsWith('\ufeff') ? 1 : 0, to: header[0].length });
  const start = header ? header[0].length : 0;
  if (!comments || source.indexOf('%%', start) < 0) return hidden;
  const protectedSpans: SourceSpan[] = [];
  // Most comments are in ordinary prose. Parse only when syntax could protect a delimiter.
  if (/[\x60~<\[\t]|(?:^|\n) {4}/.test(source)) {
    const body = source.slice(start);
    const shift = start + Number(body.startsWith('\ufeff'));
    visit(blocks.parse(body), (node) => {
      const from = node.position?.start.offset,
        to = node.position?.end.offset;
      if (from == null || to == null) return;
      if (
        node.type === 'code' ||
        node.type === 'inlineCode' ||
        node.type === 'html' ||
        node.type === 'definition'
      ) {
        protectedSpans.push({ from: from + shift, to: to + shift });
      } else if (node.type === 'link' || node.type === 'image') {
        const end = node.type === 'link' ? node.children.at(-1)?.position?.end.offset : undefined;
        protectedSpans.push({ from: (end ?? from) + shift, to: to + shift });
      }
    });
    protectedSpans.sort((a, b) => a.from - b.from);
  }
  let open = -1,
    i = 0;
  for (let at = source.indexOf('%%', start); at !== -1; at = source.indexOf('%%', at + 2)) {
    while (i < protectedSpans.length && protectedSpans[i].to <= at) {
      i++;
    }
    if (protectedSpans[i]?.from <= at || escapedAt(source, at)) continue;
    if (open < 0) open = at;
    else {
      hidden.push({ from: open, to: at + 2 });
      open = -1;
    }
  }
  return hidden;
}

export function maskSpans(source: string, spans: SourceSpan[]) {
  if (!spans.length) return source;
  let last = 0;
  const parts: string[] = [];
  for (const { from, to } of spans) {
    parts.push(source.slice(last, from), source.slice(from, to).replace(/[^\r\n\ufeff]/g, ' '));
    last = to;
  }
  return parts.join('') + source.slice(last);
}

export function maskMetadata(source: string, comments = true, yaml = true) {
  return maskSpans(source, metadataSpans(source, comments, yaml));
}
