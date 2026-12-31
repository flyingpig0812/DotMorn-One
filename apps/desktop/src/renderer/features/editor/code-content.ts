import type { SyntaxNode } from '@lezer/common';
import type { Element, ElementContent } from 'hast';

// CodeText excludes the surrounding list/quote markers. Joining the parser's
// actual text chunks keeps intentional indentation, empty lines and CRLF.
export function codeBody(node: SyntaxNode, slice: (from: number, to: number) => string) {
  return node
    .getChildren('CodeText')
    .map((n) => slice(n.from, n.to))
    .join('')
    .replace(/\r$/, '');
}

// Read the parsed code rather than slicing a fenced block from the raw note.
// Syntax highlighters may have split a line into many nested spans.
export function renderedCode(pre: Element | undefined, lineBreak: string) {
  const code = pre?.children.find((el): el is Element => el.type === 'element' && el.tagName === 'code');
  function collect(el: ElementContent): string {
    if (el.type === 'text') return el.value;
    return el.type === 'element' ? el.children.map(collect).join('') : '';
  }
  return code
    ? collect(code)
        .replace(/\r?\n$/, '')
        .replace(/\r\n|\r|\n/g, lineBreak)
    : '';
}
