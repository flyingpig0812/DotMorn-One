// Fail fast on missing translations, malformed placeholders, or untranslated JSX.
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {locales} from '../src/i18n/detection.ts';

const src = path.resolve(import.meta.dirname, '../src');
const dir = lang => path.join(src,'i18n/locales',lang);
const files = lang => readdirSync(dir(lang)).filter(f=>f.endsWith('.json')).sort();
const read = file => readFileSync(file,'utf8');
const params = text => (text.match(/\{\{[\w.]+\}\}/g) ?? []).sort();
const han = /\p{Script=Han}/u;
const expected = files('zh-CN');
const keys = new Set();
const errors = [];
for (const lang of locales) {
  const index = read(path.join(dir(lang),'index.ts'));
  assert.deepEqual(files(lang),expected,lang+' dictionary modules');
  for (const file of expected) {
    const group = file.slice(0,-5);
    const source = JSON.parse(read(path.join(dir('zh-CN'),file)));
    const current = JSON.parse(read(path.join(dir(lang),file)));
    assert.ok(index.includes("'./"+file+"'") && new RegExp('\\b'+group+'\\b').test(index.split('export default')[1]),
      'Unregistered module '+lang+'/'+group);
    assert.deepEqual(Object.keys(current).sort(),Object.keys(source).sort(),lang+'/'+group+' message IDs');
    for(const [id,value] of Object.entries(current)){
      const key = group+'.'+id;
      keys.add(key);
      assert.ok(typeof value==='string' && value.trim().length,lang+' empty message '+key);
      assert.deepEqual(params(value),params(source[id]),lang+' '+key+' placeholders');
      if(lang==='en-US' && han.test(value)) errors.push('Untranslated English message '+key);
    }
  }
}
// Inspect only rendered values. Comparisons, option IDs and arguments to
// translation functions may intentionally use the stored Chinese identifiers.
function hasUntranslatedValue(expression) {
  if (!expression) return false;
  if (ts.isStringLiteralLike(expression)) return han.test(expression.text);
  if (ts.isTemplateExpression(expression))
    return han.test(expression.head.text) || expression.templateSpans.some(span =>
      han.test(span.literal.text) || hasUntranslatedValue(span.expression));
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression))
    return hasUntranslatedValue(expression.expression);
  if (ts.isConditionalExpression(expression))
    return hasUntranslatedValue(expression.whenTrue) || hasUntranslatedValue(expression.whenFalse);
  if (ts.isBinaryExpression(expression)) {
    const op = expression.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return hasUntranslatedValue(expression.right);
    if ([ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(op))
      return hasUntranslatedValue(expression.left) || hasUntranslatedValue(expression.right);
  }
  if (ts.isElementAccessExpression(expression) || ts.isPropertyAccessExpression(expression))
    return hasUntranslatedValue(expression.expression);
  if (ts.isObjectLiteralExpression(expression))
    return expression.properties.some(p => ts.isPropertyAssignment(p) && hasUntranslatedValue(p.initializer));
  if (ts.isArrayLiteralExpression(expression)) return expression.elements.some(hasUntranslatedValue);
  return false;
}
const renderer = path.join(src,'renderer');
for (const file of readdirSync(renderer,{recursive:true}).filter(name=>/\.tsx?$/.test(name))){
  const ast = ts.createSourceFile(file,read(path.join(renderer,file)),ts.ScriptTarget.Latest,true);
  function visit(n) {
    const flag = reason => errors.push(file+':'+(ast.getLineAndCharacterOfPosition(n.getStart()).line+1)+' '+reason);
    if(ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text==='tr' &&
      n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && !keys.has(n.arguments[0].text))
      flag('Unknown translation '+n.arguments[0].text);
    if(ts.isJsxText(n) && han.test(n.text)) {
      const tag=n.parent.openingElement;
      // Language autonyms are deliberately readable in every language.
      if(!tag || tag.tagName.getText()!=='option' || !tag.attributes.properties.some(a=>a.name?.getText()==='lang'))
        flag('Use a translation for JSX text');
    }
    if(ts.isJsxAttribute(n) && /^(title|aria-label|placeholder|alt)$/.test(n.name.getText()) &&
        n.initializer && ts.isStringLiteral(n.initializer) && han.test(n.initializer.text))
      flag('Translate '+n.name.getText());
    if (ts.isJsxExpression(n) && (!ts.isJsxAttribute(n.parent) ||
        /^(title|aria-label|placeholder|alt|aria-description|aria-valuetext)$/.test(n.parent.name.getText())) &&
        hasUntranslatedValue(n.expression)) flag('Translate the rendered JSX value');
    ts.forEachChild(n,visit);
  }
  visit(ast);
}
if(errors.length) throw Error(errors.join('\n'));
console.log('i18n OK · '+locales.length+' locales · '+expected.length+' modules · '+keys.size+' messages per locale');
