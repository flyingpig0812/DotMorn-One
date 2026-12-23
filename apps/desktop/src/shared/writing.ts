export type MatchOptions = {
  query: string;
  replacement: string;
  exact: boolean;
  whole: boolean;
  regex: boolean;
};
export type Hit = { from: number; to: number; insert: string };
// CodeMirror positions count a CRLF pair as one character.
export function findText(text: string, o: MatchOptions, from = 0, to = text.length): Hit[] {
  if (!o.query) return [];
  const body = o.regex ? o.query : o.query.replace(/\\n/g, '\n').replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const source = o.whole ? '(?<![\\p{L}\\p{N}_])(?:' + body + ')(?![\\p{L}\\p{N}_])' : body;
  const re = new RegExp(source, 'gmu' + (o.exact ? '' : 'i'));
  const hits: Hit[] = [];
  let size = 0;
  for (const m of text.matchAll(re)) {
    const index = m.index!;
    if (index >= to && to !== text.length) break;
    if (index < from || index + m[0].length > to) continue;
    const sub = o.replacement.replace(/\\n/g, '\n');
    const insert = o.regex
      ? sub.replace(/\$(\$|&|\d{1,2})/g, (token, k) =>
          k === '$' ? '$' : k === '&' ? m[0] : +k > 0 && +k < m.length ? (m[+k] ?? '') : token,
        )
      : sub;
    size += insert.length;
    if (hits.length >= 100000 || size > 8 * 1024 * 1024) throw Error('结果过多，请缩小范围');
    hits.push({ from: index, to: index + m[0].length, insert });
  }
  return hits;
}

// JSON.parse validates only. Never serialize JS objects or numbers back to the document.
export function jsonLayout(input: string, compact = false) {
  try {
    JSON.parse(input);
  } catch (err) {
    const at = Number(/position (\d+)/i.exec(String(err))?.[1] ?? input.length);
    const lines = input.slice(0, at).split('\n');
    throw Error('JSON 错误 · 第 ' + lines.length + ' 行，第 ' + (lines.at(-1)!.length + 1) + ' 列');
  }
  const tokens = input.match(/"(?:[^"\\]|\\.)*"|[{}\[\]:,]|[^\s{}\[\]:,"]+/gu)!;
  if (compact) return tokens.join('');
  let level = 0,
    out = '',
    last = '';
  for (const t of tokens) {
    const closing = t === '}' || t === ']',
      opening = last === '[' || last === '{';
    if (closing) level--;
    if (level > 300 || out.length > 8 * 1024 * 1024) throw Error('JSON 层级或输出过大，保留原文');
    if (!(closing && opening) && (closing || opening || last === ',')) out += '\n' + '  '.repeat(level);
    out += t === ':' ? ': ' : t;
    if (t === '{' || t === '[') level++;
    last = t;
  }
  return out;
}
export const dialects: Record<string, 'sql' | 'mysql' | 'transactsql' | 'postgresql'> = {
  sql: 'sql',
  mysql: 'mysql',
  sqlserver: 'transactsql',
  mssql: 'transactsql',
  tsql: 'transactsql',
  pgsql: 'postgresql',
  postgres: 'postgresql',
  postgresql: 'postgresql',
};
export function sqlTokens(input: string) {
  if (/^\s*(?:GO(?:\s+\d+)?\s*(?:--.*)?$|DELIMITER\b|\\)|\$[a-z_0-9]*\$|\/\*!|[\u0000]/im.test(input))
    throw Error('批次、分隔符或特殊引用需手工排版，保留原文');
  const re =
    /\s+|--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|\\.|[^'\\])*'|"(?:""|\\.|[^"\\])*"|\x60(?:\x60\x60|[^\x60])*\x60|\[(?:\]\]|[^\]])*\]|[\p{L}\p{N}_@$]+|(?:<>|!=|>=|<=|::|\|\||:=|=>|->>|->)|[^\s'"\x60\[]/guy;
  let n = 0,
    depth = 0;
  const tokens: string[] = [];
  while (n < input.length) {
    const token = re.exec(input)?.[0];
    if (!token || (token === '/' && input[n + 1] === '*')) throw Error('字符串或注释未闭合，保留原文');
    if (token === '(') depth++;
    if (token === ')' && --depth < 0) throw Error('括号不匹配');
    if (token.trim()) tokens.push(token);
    n += token.length;
  }
  if (depth !== 0) throw Error('括号不匹配');
  return tokens;
}
