import {maskMetadata} from './md-mask.ts';
import type { Root, Text } from 'mdast';
import { toString } from 'mdast-util-to-string';
import type { TaskItem } from './contracts.ts';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visitParents } from 'unist-util-visit-parents';
import { isTaskDate, readTaskRecurrence } from './task-recurrence.ts';

const markdown = unified().use(remarkParse).use(remarkGfm);
const structuralNodes = new Set(['link', 'linkReference', 'definition', 'image', 'imageReference']);

type WikiToken = { raw: string; target: string; label: string; index: number; rawIndex: number; embed: boolean };

function wikiTokens(source: string, value: string): WikiToken[] {
  const tokens: WikiToken[] = [];
  let offset = 0;
  for (const match of source.matchAll(/(!)?\[\[([^\[\]\n\r|]+?)(?:\|([^\[\]\n\r|]+))?\]\]/gu)) {
    const index = value.indexOf(match[0], offset);
    if (index === -1) continue;
    offset = index + match[0].length;
    let escapes = 0;
    for (let position = match.index - 1; source[position] === '\\'; position--) escapes++;
    const target = match[2].trim();
    if (escapes % 2 || !target) continue;
    tokens.push({
      raw: match[0],
      target,
      label: match[3]?.trim() || target,
      index,
      rawIndex: match.index,
      embed: match[1] === '!',
    });
  }
  return tokens;
}

function sourceOf(node: Text, source: string) {
  if (node.position?.start.offset===undefined || node.position.end.offset===undefined) return node.value;
  // remark offsets exclude a leading BOM. Keep the original UTF-16 coordinate system.
  const shift=source.charCodeAt(0)===0xfeff?1:0;
  return source.slice(node.position.start.offset+shift, node.position.end.offset+shift);
}

type ParsedTask = Pick<TaskItem, 'text' | 'line' | 'offset' | 'completed' | 'dueDate' | 'priority' | 'project' | 'recurrence' | 'editable'|'parent'|'depth'|'completedDate'|'externalId'>;

function taskDetails(text: string) {
  const date = /(?:^|\s)📅\s*(\d{4}-\d{2}-\d{2})(?=\s|$)/u.exec(text)?.[1] ?? null;
  const dueDate = date && isTaskDate(date) ? date : null;
  const marker = /(?:^|\s)(⏫|🔼|🔽)(?=\s|$)/u.exec(text)?.[1];
  const priority: ParsedTask['priority'] = marker === '⏫' ? 'high' : marker === '🔼' ? 'medium' : marker === '🔽' ? 'low' : null;
  const project = /(?:^|\s)#(?:项目|project)\/([\p{L}\p{N}_/-]+)(?=\s|$)/iu.exec(text)?.[1] ?? null;
  const visibleText = text.replace(/(?:^|\s)📅\s*\d{4}-\d{2}-\d{2}(?=\s|$)/gu, ' ')
    .replace(/(?:^|\s)(?:⏫|🔼|🔽)(?=\s|$)/gu, ' ')
    .replace(/(?:^|\s)#(?:项目|project)\/[\p{L}\p{N}_/-]+(?=\s|$)/giu, ' ')
    .replace(/\s+/gu, ' ').trim();
  return { dueDate, priority, project, text: visibleText };
}

function lineBounds(source: string, lineNumber: number) {
  let current = 1;
  let start = 0;
  while (current < lineNumber && start < source.length) {
    const lf = source.indexOf('\n', start);
    const cr = source.indexOf('\r', start);
    const next = lf >= 0 && cr >= 0 ? Math.min(lf, cr) : Math.max(lf, cr);
    if (next < 0) return null;
    start = source[next] === '\r' && source[next + 1] === '\n' ? next + 2 : next + 1;
    current++;
  }
  if (current !== lineNumber) return null;
  let end = start;
  while (end < source.length && source[end] !== '\n' && source[end] !== '\r') end++;
  return { start, end };
}

export function extractTasks(source: string, tree = markdown.parse(maskMetadata(source))): ParsedTask[] {
  const tasks: ParsedTask[] = [];
  // 解析器忽略 UTF-8 BOM，写回位置仍要包含原文件中的这个字符。
  const shift = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const parents=new Map<object,number>();
  visitParents(tree, 'listItem', (item,ancestors) => {
    if (typeof item.checked !== 'boolean') return;
    const start = item.position?.start;
    const paragraph = item.children[0];
    const textStart = paragraph?.position?.start.offset;
    if (start?.offset === undefined || paragraph?.type !== 'paragraph' || textStart === undefined) return;

    // 复选框在列表标记与正文之间。以语法树确认它属于真实任务，再定位原文状态字符。
    const firstInline = paragraph.children[0]?.position?.start.offset ?? textStart;
    const prefix = source.slice(start.offset + shift, Math.max(textStart, firstInline) + shift);
    const checkbox = /\[([ xX])\]/.exec(prefix);
    if (!checkbox || (checkbox[1] !== ' ') !== item.checked) return;
    const end = paragraph.position?.end;
    const endOffset = end?.offset;
    const singleLine = end?.line === start.line && endOffset !== undefined;
    const repeat = singleLine && paragraph.children.at(-1)?.type === 'html'
      ? readTaskRecurrence(source.slice(textStart + shift, endOffset + shift))
      : null;
    const details = taskDetails(toString(paragraph, { includeHtml: false }).replace(/\s+/g, ' ').trim());
    const taskLine = start.line + (prefix.slice(0, checkbox.index).match(/\r\n|\r|\n/g)?.length ?? 0);
    const bounds = lineBounds(source, taskLine);
    const rawLine = bounds ? source.slice(bounds.start, bounds.end) : '';
    const completion=/(?:^|\s)✅\s*(\d{4}-\d{2}-\d{2})(?=\s|$)/u.exec(details.text)?.[1]
      ?? /<!--\s*dottask:[^>]*?completed=(\d{4}-\d{2}-\d{2})/.exec(rawLine)?.[1];
    const externalId=/<!--\s*dottask:id=([\w-]{1,80})[;\s]/.exec(rawLine)?.[1];
    const hasOnlySimpleChildren = paragraph.children.every((child) => child.type === 'text' || (child.type === 'html' && !!repeat && child===paragraph.children.at(-1)));
    const editable = singleLine && hasOnlySimpleChildren && /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+.+$/u.test(rawLine);
    const offset=start.offset+shift+checkbox.index+1;
    parents.set(item,offset);
    const chain=ancestors.filter(a=>parents.has(a));
    tasks.push({
      offset,...(chain.length?{parent:parents.get(chain.at(-1)!),depth:chain.length}:{}),
      line: taskLine,
      completed: item.checked,
      ...(completion&&isTaskDate(completion)?{completedDate:completion}:{}),
      ...(externalId?{externalId}:{}),
      ...details,
      dueDate: repeat?.dueDate ?? details.dueDate,
      recurrence: repeat?.recurrence ?? null,
      editable,
    });
  });
  return tasks;
}

export function extractKnowledge(source: string) {
  source=maskMetadata(source);
  const tags = new Map<string, string>();
  const links = new Map<string, number>();
  const tree = markdown.parse(source);
  visitParents(tree, 'text', (node, ancestors) => {
    if (ancestors.some((ancestor) => structuralNodes.has(ancestor.type))) return;
    const raw = sourceOf(node, source);
    const tokens = wikiTokens(raw, node.value);
    for (const token of tokens) {
      if (!links.has(token.target)) {
        const before = raw.slice(0, token.rawIndex);
        links.set(token.target, (node.position?.start.line ?? 1) + (before.match(/\n/g)?.length ?? 0));
      }
    }
    // 链接与代码是独立节点，另外排除 Wiki 链接中的 #，避免把显示名当成标签。
    const text = raw.replace(/!?\[\[[^\[\]\r\n]*\]\]/g, ' ');
    for (const match of text.matchAll(/(?:^|[^\p{L}\p{N}_#\\])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu)) {
      const tag = match[1].normalize('NFC');
      const key = tag.toLowerCase();
      if (!tags.has(key)) tags.set(key, tag);
    }
  });
  return {
    tags: [...tags.values()],
    tasks: extractTasks(source, tree),
    links: [...links].map(([target, line]) => ({ target, line })),
  };
}

export function remarkWikiLinks() {
  return (tree: Root, file: { value: string | Uint8Array }) => {
    const source = String(file.value);
    visitParents(tree, 'text', (node, ancestors) => {
      if (ancestors.some((ancestor) => structuralNodes.has(ancestor.type))) return;
      const tokens = wikiTokens(sourceOf(node, source), node.value);
      if (!tokens.length) return;
      const parent = ancestors.at(-1);
      if (!parent || !('children' in parent)) return;
      const children = parent.children as Array<Text | import('mdast').Link>;
      const index = children.indexOf(node);
      const replacement: typeof children = [];
      let offset = 0;
      for (const token of tokens) {
        if (token.index > offset) replacement.push({ type: 'text', value: node.value.slice(offset, token.index) });
        const basePath = token.target.split('#')[0].trim();
        if (token.embed && /\.base$/iu.test(basePath)) {
          replacement.push({
            type: 'link',
            url: '#',
            children: [{ type: 'text', value: token.label }],
            data: { hProperties: { dataBaseEmbed: token.target } },
          });
        } else {

          replacement.push({
            type: 'link',
            url: '#',
            children: [{ type: 'text', value: token.label }],
            data: { hProperties: { dataWikiTarget: token.target, dataEmbed:token.embed?'yes':'no' } },
          });
        }
        offset = token.index + token.raw.length;
      }
      if (offset < node.value.length) replacement.push({ type: 'text', value: node.value.slice(offset) });
      children.splice(index, 1, ...replacement);
      return index + replacement.length;
    });
  };
}

export type Reference = {
  kind: 'wiki' | 'relative';
  target: string;
  from: number;
  to: number;
  line: number;
  supported?: boolean;
};

export function fileReferences(source: string): Reference[] {
  const tree = markdown.parse(source);
  const shift = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const result: Reference[] = [];
  visitParents(tree, 'text', (node, ancestors) => {
    if (ancestors.some((ancestor) => structuralNodes.has(ancestor.type))) return;
    const start = (node.position?.start.offset ?? 0) + shift;
    const raw = source.slice(start, (node.position?.end.offset ?? 0) + shift);
    for (const token of wikiTokens(raw, node.value)) {
      const before = raw.slice(0, token.rawIndex);
      const bracketStart = start + token.rawIndex + (token.embed ? 3 : 2);
      const rawTarget = token.raw.slice(token.embed ? 3 : 2, -2).split('|')[0];
      result.push({ kind: 'wiki', target: token.target, from: bracketStart + rawTarget.length - rawTarget.trimStart().length,
        to: bracketStart + rawTarget.trimEnd().length, line: (node.position?.start.line ?? 1) + (before.match(/\n/g)?.length ?? 0) });
    }
  });
  visitParents(tree, ['link', 'image', 'definition'], (node) => {
    if (!('url' in node) || !node.position) return;
    const { start, end } = node.position;
    const lastChild = 'children' in node ? node.children.at(-1)?.position?.end.offset : undefined;
    const from = (lastChild ?? start.offset ?? 0) + shift;
    const raw = source.slice(from, (end.offset ?? 0) + shift);
    const delimiter = node.type === 'definition' ? /^\[(?:\\.|[^\]\\])+\]:\s*/u
      : node.type === 'image' ? /^!\[(?:\\.|[^\]\\])*\]\(\s*/u : /^(?:\[\s*)?\]\(\s*/u;
    const prefix = raw.match(delimiter)?.[0];
    const tail = prefix === undefined ? '' : raw.slice(prefix.length);
    let direct = '';
    let offset = from + (prefix?.length ?? 0);
    if (tail.startsWith('<')) {
      direct = tail.match(/^<((?:\\.|[^>\\\r\n])*)>/u)?.[1] ?? '';
      offset++;
    } else {
      // 只替换目标本身。保留可选标题、链接文字、尖括号和周围空白。
      let balance = 0;
      for (let i = 0; i < tail.length; i++) {
        const character = tail[i];
        if (character === '\\' && i + 1 < tail.length) { i++; continue; }
        if (/\s/u.test(character) || (character === ')' && balance === 0)) break;
        if (character === '(') balance++;
        if (character === ')') balance--;
        direct = tail.slice(0, i + 1);
      }
    }
    const supported = direct === node.url && direct.length > 0;
    result.push({ kind: 'relative', target: node.url, from: offset, to: offset + direct.length, line: start.line, supported });
  });
  return result;
}

// Limit global replacements to ordinary text spans. Protect links, wiki targets, code, HTML and frontmatter.
export function replaceBody(text:string,query:string,value:string){
  const offset=text.startsWith('\uFEFF')?1:0;
  const body=text.slice(offset);
  const yaml=/^---[ \t]*\r?\n/.test(body)?/^---[ \t]*\r?\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(body)?.[0].length??body.length:0;
  const edits:{from:number;to:number}[]=[],preview:string[]=[];
  if(!query||query===value||/[\r\n]/.test(query+value))return {content:text,count:0,preview};
  visitParents(markdown.parse(body),'text',(n,parents)=>{
    if(!n.position||parents.some(p=>structuralNodes.has(p.type)))return;
    const a=n.position.start.offset!,b=n.position.end.offset!;
    if(a<yaml||body.slice(a,b)!==n.value||/\[\[|\]\]|<!--/.test(n.value))return;
    let pos=0;
    while((pos=n.value.indexOf(query,pos))!==-1){
      const from=offset+a+pos;edits.push({from,to:from+query.length});
      if(edits.length>10000||edits.length*value.length>4194304)throw Error('替换内容过多，请缩小范围');
      const l=Math.max(0,pos-23),r=pos+query.length+23;
      preview.push(n.value.slice(l,r)+'  →  '+n.value.slice(l,pos)+value+n.value.slice(pos+query.length,r));pos+=query.length;
    }
  });
  let result='',cursor=0;for(const edit of edits){result+=text.slice(cursor,edit.from)+value;cursor=edit.to}
  return {content:result+text.slice(cursor),count:edits.length,preview};
}
