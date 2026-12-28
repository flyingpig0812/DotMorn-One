import assert from 'node:assert/strict';
import test from 'node:test';
import { compileFormula, evaluateFormula } from './reference/main/base-formulas.ts';
import type { FormulaValue } from './reference/main/base-formulas.ts';

function run(source: string, props: Record<string, FormulaValue> = {}, formulas: Record<string, string> = {}) {
  const stack = new Set<string>();
  const context = {
    readProperty: (property: string) => {
      if (Object.hasOwn(props, property)) return props[property];
      const stripped = property.replace(/^note\./u, '');
      return Object.hasOwn(props, stripped) ? props[stripped] : null;
    },
    readFormula: (name: string): FormulaValue => {
      if (!Object.hasOwn(formulas, name)) throw new Error('找不到公式：' + name);
      if (stack.has(name)) throw new Error('循环引用：' + name);
      stack.add(name);
      try {
        return evaluateFormula(compileFormula(formulas[name]), context);
      } finally {
        stack.delete(name);
      }
    },
  };
  return evaluateFormula(compileFormula(source), context);
}

test('安全公式求值器支持四则运算、条件分支、日期差、字符串与列表函数', () => {
  assert.equal(run('note.score * 10 + 5', { score: 2.5 }), 30);
  assert.equal(run('round(note.score / 3, 2)', { score: 10 }), 3.33);
  assert.equal(run('if(note.score >= 8, "高", "普通")', { score: 9 }), '高');
  assert.equal(run('note.score >= 8 ? "高" : "普通"', { score: 4 }), '普通');
  assert.equal(run('daysBetween(note.start, note.end)', { start: '2026-12-01', end: '2026-12-18' }), 17);
  assert.equal(run('note.tags.contains("sql")', { tags: ['SQL', 'Desktop'] }), true);
  assert.equal(run('coalesce(note.nickname, note.name, "匿名")', { name: '张三' }), '张三');
  assert.equal(run('formula.base * 2', { score: 4 }, { base: 'note.score + 1' }), 10);
});

test('公式求值器拦截除零、循环依赖、超深嵌套与不支持的调用', () => {
  assert.throws(() => run('10 / 0'), /除数不能为 0/u);
  assert.throws(() => run('formula.a', {}, { a: 'formula.b + 1', b: 'formula.a + 1' }), /循环/u);
  assert.throws(() => run('('.repeat(25) + '1' + ')'.repeat(25)), /嵌套/u);
  assert.throws(() => run('eval("1+1")'), /不支持函数/u);
  assert.throws(() => run('note.score.constructor()'), /不支持方法/u);
});
