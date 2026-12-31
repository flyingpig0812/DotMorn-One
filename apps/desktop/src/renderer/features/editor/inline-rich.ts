import type { RootContent, Text } from 'mdast';
import { initial, inlineSpans, type InlineSpan } from './markdown-inline.ts';
import type { Options } from './MarkdownSettings.tsx';

// remark has already decoded escapes. Remember which punctuation was literal
// so a second pass never turns an escaped delimiter into a new style.
function rememberEscapes(text: Text, source: string, offset: number, protectedAt: Set<number>) {
  const pos = text.position;
  if (!pos) return;
  const raw = source.slice(pos.start.offset, pos.end.offset);
  if (!/[\\&]/.test(raw) || !/[~=^@]/.test(text.value)) return;
  const value = text.value;
  for (let i = 0, p = 0; i < raw.length && p < value.length; i++) {
    if (raw[i] === '\\' && /[!-/:-@[-\x60{-~]/.test(raw[i + 1] || '') && raw[i + 1] === value[p]) {
      protectedAt.add(offset + p++);
      i++;
      continue;
    }
    if (raw[i] === '&') {
      const entity = /^&(?:#(?:x[\da-f]+|\d+)|[a-z][a-z\d]+);/i.exec(raw.slice(i, i + 40));
      if (entity && !value.startsWith(entity[0], p)) {
        protectedAt.add(offset + p);
        p += value.codePointAt(p)! > 65535 ? 2 : 1;
        i += entity[0].length - 1;
        continue;
      }
    }
    if (raw[i] === value[p]) p++;
  }
}

// Treat each already parsed child as an opaque slot. A highlight can surround
// emphasis or inline code, but its contents are never parsed as plain Markdown.
export function styleText(children: RootContent[], o: Options, source: string, quote = false) {
  let line = '';
  const slots = new Map<number, RootContent>(),
    protectedAt = new Set<number>();
  for (const child of children) {
    if (child.type === 'text') {
      rememberEscapes(child, source, line.length, protectedAt);
      line += child.value;
    } else {
      slots.set(line.length, child);
      line += '\ufffc';
    }
  }
  const spans = inlineSpans(line, { ...o, math: false }, (at) => protectedAt.has(at));
  const breaks = (quote || o.soft) && line.includes('\n');
  if (!spans.length && !breaks) return;
  const out: RootContent[] = [];
  const stack: { end: number; innerEnd: number; target: RootContent[] }[] = [];
  let target = out,
    pos = 0;
  const plain = (to: number) => {
    let a = pos;
    for (; pos < to; pos++) {
      const node = slots.get(pos);
      if (!node && (!breaks || line[pos] !== '\n')) continue;
      if (pos > a) target.push({ type: 'text', value: line.slice(a, pos) });
      target.push(node ?? { type: 'break' });
      a = pos + 1;
    }
    if (to > a) target.push({ type: 'text', value: line.slice(a, to) });
  };
  function finish(at: number) {
    while (stack.length && stack.at(-1)!.end <= at) {
      const parent = stack.pop()!;
      plain(parent.innerEnd);
      target = parent.target;
      pos = parent.end;
    }
  }
  function append({ tag, from, to, width }: InlineSpan) {
    finish(from);
    if (from < pos || to > (stack.at(-1)?.innerEnd ?? line.length)) return;
    plain(from);
    const inner: RootContent[] = [];
    const attrs: Record<string, string> = {};
    if (tag === 'mention') {
      const name = line.slice(from + 1, to);
      attrs.className = 'dt-mention';
      attrs.title = '@' + name;
      attrs.ariaLabel = '@' + name;
      if (o.mentionAvatars) attrs.dataInitial = initial(name);
    }
    target.push({
      type: 'emphasis',
      data: { hName: tag === 'mention' ? 'span' : tag, hProperties: attrs },
      children: inner,
    } as RootContent);
    stack.push({ end: to, innerEnd: to - (tag === 'mention' ? 0 : width), target });
    target = inner;
    pos = from + width;
  }
  for (const m of spans) append(m);
  finish(line.length);
  plain(line.length);
  children.splice(0, children.length, ...out);
}
