import 'katex/dist/katex.min.css';
export { default as parse } from 'remark-math';
export { default as render } from 'rehype-katex';
import katex from 'katex';
export function renderInline(node: HTMLElement, source: string) {
  katex.render(source, node, {
    throwOnError: false,
    trust: false,
    strict: 'ignore',
    maxSize: 20,
    maxExpand: 500,
  });
}
