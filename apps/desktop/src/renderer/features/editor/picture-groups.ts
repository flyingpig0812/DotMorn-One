import type { Element, Root } from 'hast';
import type { analyzeLayout } from './markdown-layout.ts';
import { readPicture } from './picture-format.ts';

/** Pair only siblings picked by the shared layout pass, without interpreting raw HTML. */
export function pictureGroups(layout: ReturnType<typeof analyzeLayout>) {
  return (tree: Root) => {
    function visit(parent: Root | Element) {
      const children = parent.children;
      for (let i = children.length - 1; i >= 0; i--) {
        const node = children[i];
        if (node.type === 'raw') {
          const offset = node.position?.start.offset;
          if (
            offset != null &&
            readPicture(node.value).raw === node.value &&
            node.value &&
            (children[i - 1]?.type === 'element' || children[i - 1]?.type === 'text')
          ) {
            let previous = i - 1;
            const gap = children[previous];
            if (gap?.type === 'text' && /^[ \t]$/.test(gap.value)) previous--;
            const before = children[previous];
            if (
              before?.type === 'element' &&
              before.tagName === 'img' &&
              readPicture(layout.text.slice(before.position?.end.offset)).raw
            )
              children.splice(previous + 1, i - previous);
          }
          continue;
        }
        if (node.type !== 'element') continue;
        visit(node);
        const line = node.position?.start.line;
        if (!line || i < 1 || (node.tagName !== 'p' && node.tagName !== 'img')) continue;
        const group = layout.pictures.get(line)?.pair;
        if (!group) continue;
        let j = i - 1;
        while (j >= 0 && children[j].type === 'text') j--;
        const copy = children[j];
        if (
          copy?.type !== 'element' ||
          !/^(p|ul|ol)$/.test(copy.tagName) ||
          copy.position?.start.line !== group.start
        )
          continue;
        const wrapper: Element = {
          type: 'element',
          tagName: 'div',
          properties: {
            className: ['dt-picture-pair', group.side, ...(group.auto ? ['dt-pair-auto'] : [])],
            style: '--picture-share:' + group.share + '%',
          },
          children: [copy, node],
        };
        children.splice(j, i - j + 1, wrapper);
        i = j;
      }
    }
    visit(tree);
  };
}
