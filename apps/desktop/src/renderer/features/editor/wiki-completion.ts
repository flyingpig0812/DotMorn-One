import { autocompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { NoteChoice } from '../../../shared/contracts.ts';
import { searchText, wikiResolver } from '../../../shared/knowledge.ts';

const excluded = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'Link', 'Image', 'URL']);

export function wikiCompletion(list: () => NoteChoice[]) {
  return autocompletion({
    override: [
      (context) => {
        const prefix = context.matchBefore(/\[\[[^\[\]\r\n|]*/u);
        if (!prefix || context.state.readOnly) return null;

        for (let node = syntaxTree(context.state).resolveInner(prefix.from, 1); node; node = node.parent!) {
          if (excluded.has(node.name)) return null;
        }
        const line = context.state.doc.lineAt(prefix.from);
        const escapes = line.text.slice(0, prefix.from - line.from).match(/\\+$/)?.[0].length ?? 0;
        if (escapes % 2) return null;

        const keyword = searchText(prefix.text.slice(2).trim());
        const notes = list();
        const resolve = wikiResolver(notes);
        const matching = notes.filter((note) => searchText(note.path).includes(keyword));
        const options = matching
          .filter((note) => !/[\[\]|]/.test(note.path))
          .slice(0, 60)
          .map((note) => {
            const ambiguous = resolve(note.title).length > 1;
            const target = note.path.includes('/')
              ? note.path.replace(/\.md$/i, '')
              : ambiguous
                ? './' + note.title
                : note.title;
            return {
              label: note.title,
              detail: note.path,
              apply: (
                view: import('@codemirror/view').EditorView,
                _completion: unknown,
                from: number,
                to: number,
              ) => {
                const closing = view.state.sliceDoc(to, to + 2) === ']]' ? 2 : 0;
                const insert = target + ']]';
                view.dispatch({
                  changes: { from, to: to + closing, insert },
                  selection: { anchor: from + insert.length },
                });
              },
            };
          });
        return options.length ? { from: prefix.from + 2, options, filter: false } : null;
      },
    ],
    activateOnTyping: true,
    activateOnTypingDelay: 75,
  });
}
