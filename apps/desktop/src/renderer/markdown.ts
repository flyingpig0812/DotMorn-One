import Slugger from 'github-slugger';
import { toString } from 'mdast-util-to-string';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

export type Range = { line: number; text: string; level: number; id: string };

const markdown = unified().use(remarkParse).use(remarkGfm);

export function outline(source: string): Range[] {
  const slugger = new Slugger();
  const result: Range[] = [];
  visit(markdown.parse(source), 'heading', (node) => {
    const label = toString(node, { includeImageAlt: false, includeHtml: false });
    const id = slugger.slug(label);
    if (node.position) result.push({ line: node.position.start.line, text: label, level: node.depth, id });
  });
  return result;
}
