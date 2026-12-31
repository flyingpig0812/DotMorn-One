import { markdownLanguage } from '@codemirror/lang-markdown';
import type { Tree } from '@lezer/common';
import { maskSpans, metadataSpans } from '../../../shared/md-mask.ts';
import { definitions, type InlineOptions } from './markdown-inline.ts';
import { analyzeLayout } from './markdown-layout.ts';
import { layoutDefaults, type LayoutOptions } from './picture-format.ts';
import { tableProjection } from './table-pipes.ts';

export type DocumentOptions = InlineOptions & Partial<LayoutOptions>;

// A projection changes only what a renderer sees. Selection and clipboard offsets
// always point at the original text, including virtual list indentation and pipes.
export function displaySource(doc: string, options: { comments?: boolean }) {
  const hidden = metadataSpans(doc, options.comments);
  const visible = maskSpans(doc, hidden);
  const pipes = tableProjection(visible);
  return { hidden, visible, pipes };
}

export function projectForCopy(doc: string, tree: Tree, options: DocumentOptions) {
  const { hidden, pipes } = displaySource(doc, options);
  const base = pipes.text === doc ? tree : markdownLanguage.parser.parse(pipes.text);
  const layout = analyzeLayout(pipes.text, { ...layoutDefaults, ...options }, () => base);
  const syntax = layout.tree ?? base;
  return {
    syntax,
    hidden,
    text: layout.text,
    refs: definitions(layout.text, syntax),
    sourceAt: (at: number) => pipes.sourceAt(layout.sourceAt(at)),
    previewAt: (at: number) => layout.previewAt(pipes.previewAt(at)),
  };
}
