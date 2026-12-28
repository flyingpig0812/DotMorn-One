import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '../src');
const sources = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts') && !f.startsWith('mobile/'))
  .sort();

function target(file: string, specifier: string) {
  return path.posix.join(path.posix.dirname(file), specifier.split('?')[0]);
}

// Include erased type imports and lazy modules when checking ownership. Lazy edges do
// not belong to the synchronous evaluation graph used for cycle detection.
test('production modules respect desktop boundaries, including type-only imports', () => {
  for (const file of sources) {
    const code = readFileSync(path.join(root, file), 'utf8');
    const ast = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    const check = (n: ts.Node) => {
      if (
        ts.isStringLiteral(n) &&
        n.text.startsWith('.') &&
        (ts.isImportDeclaration(n.parent) ||
          ts.isExportDeclaration(n.parent) ||
          ts.isLiteralTypeNode(n.parent) ||
          (ts.isCallExpression(n.parent) && n.parent.expression.kind === ts.SyntaxKind.ImportKeyword))
      ) {
        const dep = target(file, n.text);
        const edge = file + ' → ' + dep;
        assert.doesNotMatch(dep, /^(main|mcp|\.\.\/tests)\//, edge);
        if (file.startsWith('shared/')) assert.doesNotMatch(dep, /^(platform|renderer)\//, edge);
        if (file.startsWith('renderer/ui/')) assert.doesNotMatch(dep, /^renderer\/(app|features)\//, edge);
        if (file.startsWith('renderer/features/')) assert.doesNotMatch(dep, /^renderer\/app\//, edge);
      }
      ts.forEachChild(n, check);
    };
    check(ast);
  }
});

test('synchronous JavaScript imports have no cycles', () => {
  const edges = new Map<string, string[]>();
  for (const file of sources) {
    const code = readFileSync(path.join(root, file), 'utf8');
    const { outputText } = ts.transpileModule(code, {
      fileName: file,
      compilerOptions: {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    const ast = ts.createSourceFile(file + '.js', outputText, ts.ScriptTarget.Latest);
    const deps: string[] = [];
    for (const node of ast.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec) && spec.text.startsWith('.') && !spec.text.includes('?worker'))
        deps.push(target(file, spec.text));
    }
    edges.set(file, deps);
  }
  const stack: string[] = [],
    done = new Set<string>();
  function visit(file: string) {
    if (done.has(file)) return;
    const start = stack.indexOf(file);
    if (start >= 0) assert.fail([...stack.slice(start), file].join(' → '));
    stack.push(file);
    for (const dep of edges.get(file) ?? []) visit(dep);
    stack.pop();
    done.add(file);
  }
  sources.forEach(visit);
});
