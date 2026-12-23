import type { NotePropertyValue } from '../shared/contracts.ts';

export type FormulaValue = NotePropertyValue | null;

type TokenKind =
  | 'number'
  | 'string'
  | 'ident'
  | 'op'
  | 'punct'
  | 'eof';

type Token = { kind: TokenKind; value: string; position: number };

export type FormulaNode =
  | { kind: 'literal'; value: FormulaValue }
  | { kind: 'ident'; name: string }
  | { kind: 'member'; object: FormulaNode; property: string }
  | { kind: 'index'; object: FormulaNode; key: string }
  | { kind: 'unary'; op: '-' | '!'; argument: FormulaNode }
  | { kind: 'binary'; op: string; left: FormulaNode; right: FormulaNode }
  | { kind: 'ternary'; condition: FormulaNode; consequent: FormulaNode; alternate: FormulaNode }
  | { kind: 'call'; name: string; args: FormulaNode[] }
  | { kind: 'method'; object: FormulaNode; name: string; args: FormulaNode[] };

const maxFormulaLength = 1024;
const maxTokens = 256;
const maxDepth = 16;
const maxSteps = 400;
const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/u;

const twoCharOps = new Set(['==', '!=', '>=', '<=', '&&', '||']);
const oneCharOps = new Set(['+', '-', '*', '/', '%', '!', '>', '<']);
const punctChars = new Set(['(', ')', '[', ']', ',', '.', '?', ':']);

function tokenize(source: string): Token[] {
  if (typeof source !== 'string' || !source.trim()) throw new Error('公式不能为空。');
  if (source.length > maxFormulaLength) throw new Error('公式长度超出支持上限。');
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/u.test(ch)) { i++; continue; }
    if (tokens.length >= maxTokens) throw new Error('公式过于复杂。');
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let text = '';
      let closed = false;
      while (j < source.length) {
        const current = source[j];
        if (current === '\\' && j + 1 < source.length) {
          const escaped = source[j + 1];
          if (escaped === 'n') text += '\n';
          else if (escaped === 'r') text += '\r';
          else if (escaped === 't') text += '\t';
          else text += escaped;
          j += 2;
          continue;
        }
        if (current === quote) { closed = true; j++; break; }
        text += current;
        j++;
      }
      if (!closed) throw new Error('公式中的字符串未闭合。');
      tokens.push({ kind: 'string', value: text, position: i });
      i = j;
      continue;
    }
    if (/\d/u.test(ch)) {
      const match = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/u.exec(source.slice(i));
      if (!match) throw new Error('公式中的数字无效。');
      tokens.push({ kind: 'number', value: match[0], position: i });
      i += match[0].length;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (twoCharOps.has(two)) {
      tokens.push({ kind: 'op', value: two, position: i });
      i += 2;
      continue;
    }
    if (oneCharOps.has(ch)) {
      tokens.push({ kind: 'op', value: ch, position: i });
      i++;
      continue;
    }
    if (punctChars.has(ch)) {
      tokens.push({ kind: 'punct', value: ch, position: i });
      i++;
      continue;
    }
    const ident = /^[\p{L}_][\p{L}\p{N}_-]*/u.exec(source.slice(i));
    if (ident) {
      tokens.push({ kind: 'ident', value: ident[0], position: i });
      i += ident[0].length;
      continue;
    }
    throw new Error('公式包含不支持的字符：' + ch);
  }
  tokens.push({ kind: 'eof', value: '', position: source.length });
  return tokens;
}

class Parser {
  private readonly tokens: Token[];
  private cursor = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek() {
    return this.tokens[this.cursor];
  }

  private next() {
    return this.tokens[this.cursor++];
  }

  private match(kind: TokenKind, value?: string) {
    const token = this.peek();
    if (token.kind !== kind || (value !== undefined && token.value !== value)) return false;
    this.cursor++;
    return true;
  }

  private expect(kind: TokenKind, value?: string) {
    const token = this.peek();
    if (token.kind !== kind || (value !== undefined && token.value !== value)) {
      throw new Error(`公式语法错误，预期 ${value ?? kind}。`);
    }
    return this.next();
  }

  parse(): FormulaNode {
    const node = this.parseTernary(0);
    if (this.peek().kind !== 'eof') throw new Error('公式尾部存在多余内容。');
    return node;
  }

  private checkDepth(depth: number) {
    if (depth > maxDepth) throw new Error('公式嵌套层数超出限制。');
  }

  private parseTernary(depth: number): FormulaNode {
    this.checkDepth(depth);
    const condition = this.parseOr(depth);
    if (this.match('punct', '?')) {
      const consequent = this.parseTernary(depth + 1);
      this.expect('punct', ':');
      const alternate = this.parseTernary(depth + 1);
      return { kind: 'ternary', condition, consequent, alternate };
    }
    return condition;
  }

  private parseOr(depth: number): FormulaNode {
    let left = this.parseAnd(depth);
    while (this.match('op', '||')) {
      left = { kind: 'binary', op: '||', left, right: this.parseAnd(depth) };
    }
    return left;
  }

  private parseAnd(depth: number): FormulaNode {
    let left = this.parseEquality(depth);
    while (this.match('op', '&&')) {
      left = { kind: 'binary', op: '&&', left, right: this.parseEquality(depth) };
    }
    return left;
  }

  private parseEquality(depth: number): FormulaNode {
    let left = this.parseComparison(depth);
    while (this.peek().kind === 'op' && (this.peek().value === '==' || this.peek().value === '!=')) {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseComparison(depth) };
    }
    return left;
  }

  private parseComparison(depth: number): FormulaNode {
    let left = this.parseAdditive(depth);
    while (this.peek().kind === 'op' && ['>', '>=', '<', '<='].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseAdditive(depth) };
    }
    return left;
  }

  private parseAdditive(depth: number): FormulaNode {
    let left = this.parseMultiplicative(depth);
    while (this.peek().kind === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseMultiplicative(depth) };
    }
    return left;
  }

  private parseMultiplicative(depth: number): FormulaNode {
    let left = this.parseUnary(depth);
    while (this.peek().kind === 'op' && ['*', '/', '%'].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseUnary(depth) };
    }
    return left;
  }

  private parseUnary(depth: number): FormulaNode {
    this.checkDepth(depth);
    if (this.peek().kind === 'op' && (this.peek().value === '-' || this.peek().value === '!')) {
      const op = this.next().value as '-' | '!';
      return { kind: 'unary', op, argument: this.parseUnary(depth + 1) };
    }
    return this.parsePostfix(depth);
  }

  private parseArgs(depth: number) {
    const args: FormulaNode[] = [];
    if (!this.match('punct', ')')) {
      do {
        args.push(this.parseTernary(depth + 1));
        if (args.length > 16) throw new Error('函数参数过多。');
      } while (this.match('punct', ','));
      this.expect('punct', ')');
    }
    return args;
  }

  private parsePostfix(depth: number): FormulaNode {
    let node = this.parsePrimary(depth);
    while (true) {
      if (this.match('punct', '.')) {
        const prop = this.expect('ident').value;
        if (this.match('punct', '(')) {
          node = { kind: 'method', object: node, name: prop, args: this.parseArgs(depth + 1) };
        } else {
          node = { kind: 'member', object: node, property: prop };
        }
        continue;
      }
      if (this.match('punct', '[')) {
        const key = this.expect('string').value;
        this.expect('punct', ']');
        node = { kind: 'index', object: node, key };
        continue;
      }
      break;
    }
    return node;
  }

  private parsePrimary(depth: number): FormulaNode {
    this.checkDepth(depth);
    const token = this.peek();
    if (token.kind === 'number') {
      this.next();
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new Error('公式数字超出范围。');
      return { kind: 'literal', value };
    }
    if (token.kind === 'string') {
      this.next();
      return { kind: 'literal', value: token.value };
    }
    if (token.kind === 'ident') {
      this.next();
      if (token.value === 'true') return { kind: 'literal', value: true };
      if (token.value === 'false') return { kind: 'literal', value: false };
      if (token.value === 'null') return { kind: 'literal', value: null };
      if (this.match('punct', '(')) {
        return { kind: 'call', name: token.value, args: this.parseArgs(depth + 1) };
      }
      return { kind: 'ident', name: token.value };
    }
    if (this.match('punct', '(')) {
      const inner = this.parseTernary(depth + 1);
      this.expect('punct', ')');
      return inner;
    }
    throw new Error('公式语法错误。');
  }
}

export function compileFormula(source: string): FormulaNode {
  return new Parser(tokenize(source)).parse();
}

export type FormulaContext = {
  readProperty: (property: string) => FormulaValue;
  readFormula: (name: string) => FormulaValue;
};

function isTruthy(value: FormulaValue) {
  if (value === null || value === false || value === 0 || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function asNumber(value: FormulaValue, message: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(message);
  return value;
}

function parseIsoDate(value: FormulaValue): number | null {
  if (typeof value !== 'string' || !isoDatePattern.test(value)) return null;
  const parsed = Date.parse(value + 'T00:00:00.000Z');
  if (Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) return null;
  return parsed;
}

function compareValues(left: FormulaValue, right: FormulaValue, op: string): boolean {
  if (op === '==') {
    if (Array.isArray(left) && Array.isArray(right)) {
      return left.length === right.length && left.every((item, i) => item === right[i]);
    }
    return left === right;
  }
  if (op === '!=') return !compareValues(left, right, '==');
  if (left === null || right === null) return false;
  if (typeof left === 'number' && typeof right === 'number') {
    if (op === '>') return left > right;
    if (op === '>=') return left >= right;
    if (op === '<') return left < right;
    return left <= right;
  }
  const leftDate = parseIsoDate(left);
  const rightDate = parseIsoDate(right);
  if (leftDate !== null && rightDate !== null) {
    if (op === '>') return leftDate > rightDate;
    if (op === '>=') return leftDate >= rightDate;
    if (op === '<') return leftDate < rightDate;
    return leftDate <= rightDate;
  }
  throw new Error('大小比较需要数字或 YYYY-MM-DD 日期。');
}

function toStringValue(value: FormulaValue): string {
  if (value === null) return '';
  if (Array.isArray(value)) return value.join('、');
  return String(value);
}

function normalizeResult(value: FormulaValue): FormulaValue {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('公式计算结果无效。');
    return Object.is(value, -0) ? 0 : value;
  }
  return value;
}

function evaluateNode(node: FormulaNode, context: FormulaContext, budget: { steps: number }): FormulaValue {
  if (++budget.steps > maxSteps) throw new Error('公式计算步数超出限制。');
  switch (node.kind) {
    case 'literal':
      return node.value;
    case 'ident':
      return context.readProperty('note.' + node.name);
    case 'member': {
      if (node.object.kind === 'ident') {
        const prefix = node.object.name;
        if (prefix === 'formula') return context.readFormula(node.property);
        if (prefix === 'file' || prefix === 'note') return context.readProperty(prefix + '.' + node.property);
      }
      const target = evaluateNode(node.object, context, budget);
      if (node.property === 'length') {
        if (typeof target === 'string' || Array.isArray(target)) return target.length;
        return 0;
      }
      throw new Error('公式不支持属性访问 .' + node.property + '。');
    }
    case 'index': {
      if (node.object.kind === 'ident' && node.object.name === 'note') {
        return context.readProperty('note[' + JSON.stringify(node.key) + ']');
      }
      if (node.object.kind === 'ident' && node.object.name === 'formula') {
        return context.readFormula(node.key);
      }
      throw new Error('公式仅支持 note["字段"] 或 formula["名称"] 索引。');
    }
    case 'unary': {
      const value = evaluateNode(node.argument, context, budget);
      if (node.op === '!') return !isTruthy(value);
      if (value === null) return null;
      return normalizeResult(-asNumber(value, '负号仅支持数字。'));
    }
    case 'ternary':
      return isTruthy(evaluateNode(node.condition, context, budget))
        ? evaluateNode(node.consequent, context, budget)
        : evaluateNode(node.alternate, context, budget);
    case 'binary': {
      if (node.op === '&&') {
        const left = evaluateNode(node.left, context, budget);
        return isTruthy(left) ? evaluateNode(node.right, context, budget) : left;
      }
      if (node.op === '||') {
        const left = evaluateNode(node.left, context, budget);
        return isTruthy(left) ? left : evaluateNode(node.right, context, budget);
      }
      const left = evaluateNode(node.left, context, budget);
      const right = evaluateNode(node.right, context, budget);
      if (['==', '!=', '>', '>=', '<', '<='].includes(node.op)) {
        return compareValues(left, right, node.op);
      }
      if (node.op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          return toStringValue(left) + toStringValue(right);
        }
        if (left === null || right === null) return null;
        return normalizeResult(asNumber(left, '加法需要数字或文本。') + asNumber(right, '加法需要数字或文本。'));
      }
      if (left === null || right === null) return null;
      const a = asNumber(left, '算术运算需要数字。');
      const b = asNumber(right, '算术运算需要数字。');
      if (node.op === '-') return normalizeResult(a - b);
      if (node.op === '*') return normalizeResult(a * b);
      if (node.op === '/') {
        if (b === 0) throw new Error('公式除数不能为 0。');
        return normalizeResult(a / b);
      }
      if (node.op === '%') {
        if (b === 0) throw new Error('公式取模除数不能为 0。');
        return normalizeResult(a % b);
      }
      throw new Error('不支持的运算符：' + node.op);
    }
    case 'call': {
      const name = node.name.toLowerCase();
      if (name === 'if') {
        if (node.args.length < 2 || node.args.length > 3) throw new Error('if 函数需要 2 至 3 个参数。');
        const cond = evaluateNode(node.args[0], context, budget);
        return isTruthy(cond)
          ? evaluateNode(node.args[1], context, budget)
          : (node.args[2] ? evaluateNode(node.args[2], context, budget) : null);
      }
      const args = node.args.map((arg) => evaluateNode(arg, context, budget));
      switch (name) {
        case 'coalesce':
          return args.find((item) => item !== null && item !== '') ?? null;
        case 'empty':
          return !isTruthy(args[0] ?? null);
        case 'len':
        case 'length': {
          const target = args[0] ?? null;
          if (typeof target === 'string' || Array.isArray(target)) return target.length;
          return 0;
        }
        case 'round': {
          if (args[0] === null || args[0] === undefined) return null;
          const value = asNumber(args[0], 'round 需要数字参数。');
          const digits = args[1] === undefined || args[1] === null ? 0 : asNumber(args[1], '小数位数需要数字。');
          const factor = 10 ** Math.max(0, Math.min(8, Math.trunc(digits)));
          return normalizeResult(Math.round(value * factor) / factor);
        }
        case 'abs':
          return args[0] === null || args[0] === undefined ? null : normalizeResult(Math.abs(asNumber(args[0], 'abs 需要数字参数。')));
        case 'min':
        case 'max': {
          const nums = args.filter((item): item is number => typeof item === 'number' && Number.isFinite(item));
          if (!nums.length) return null;
          return name === 'min' ? Math.min(...nums) : Math.max(...nums);
        }
        case 'lower':
          return args[0] === null || args[0] === undefined ? null : toStringValue(args[0]).toLowerCase();
        case 'upper':
          return args[0] === null || args[0] === undefined ? null : toStringValue(args[0]).toUpperCase();
        case 'trim':
          return args[0] === null || args[0] === undefined ? null : toStringValue(args[0]).trim();
        case 'string':
          return toStringValue(args[0] ?? null);
        case 'number': {
          const value = args[0] ?? null;
          if (value === null || value === '') return null;
          const converted = Number(value);
          if (!Number.isFinite(converted)) throw new Error('无法将值转换为数字。');
          return converted;
        }
        case 'contains': {
          const haystack = args[0] ?? null;
          const needle = args[1] ?? null;
          if (haystack === null || needle === null) return false;
          if (Array.isArray(haystack)) return haystack.some((item) => item.toLowerCase() === toStringValue(needle).toLowerCase());
          if (typeof haystack === 'string') return haystack.toLowerCase().includes(toStringValue(needle).toLowerCase());
          return false;
        }
        case 'daysbetween': {
          const a = parseIsoDate(args[0] ?? null);
          const b = parseIsoDate(args[1] ?? null);
          if (a === null || b === null) return null;
          return Math.round((b - a) / 86400000);
        }
        default:
          throw new Error('公式不支持函数 ' + node.name + '。');
      }
    }
    case 'method': {
      const target = evaluateNode(node.object, context, budget);
      const args = node.args.map((arg) => evaluateNode(arg, context, budget));
      const name = node.name.toLowerCase();
      if (name === 'contains') {
        const needle = args[0] ?? null;
        if (target === null || needle === null) return false;
        if (Array.isArray(target)) return target.some((item) => item.toLowerCase() === toStringValue(needle).toLowerCase());
        if (typeof target === 'string') return target.toLowerCase().includes(toStringValue(needle).toLowerCase());
        return false;
      }
      if (name === 'lower') return target === null ? null : toStringValue(target).toLowerCase();
      if (name === 'upper') return target === null ? null : toStringValue(target).toUpperCase();
      if (name === 'trim') return target === null ? null : toStringValue(target).trim();
      throw new Error('公式不支持方法 .' + node.name + '()。');
    }
  }
}

export function evaluateFormula(node: FormulaNode, context: FormulaContext): FormulaValue {
  return evaluateNode(node, context, { steps: 0 });
}
