import type { Entry, NoteChoice } from './contracts.ts';

export function noteTitle(path: string) {
  return path.split('/').at(-1)!.replace(/\.md$/i, '');
}

export function isTemplate(path: string) {
  return /^templates\/.+\.md$/i.test(path);
}

export function noteChoices(entries: Entry[]): NoteChoice[] {
  const choices: NoteChoice[] = [];
  function visit(items: Entry[]) {
    for (const item of items) {
      if (item.children) visit(item.children);
      else if (/\.md$/i.test(item.path)) choices.push({ path: item.path, title: item.name });
    }
  }
  visit(entries);
  return choices;
}

const key = (name: string) => name.normalize('NFC').toLowerCase().replace(/\.md$/i, '');

export function searchText(value: string) {
  return value.normalize('NFKC').toLowerCase();
}

// Match the note index's directory comparison. Include the final separator
// so "A/Work" includes children, but never matches a sibling "A/Work2".
export function searchFolderPrefix(directory: string) {
  const key = searchText(directory.trim()).replaceAll('\\', '/').replace(/\/+$/, '');
  return key ? key + '/' : '';
}

export function wikiResolver(notes: NoteChoice[]) {
  // Most files in a scan do not have a visible link. Only construct a
  // lookup table when a link actually requests one, once per note snapshot.
  function lookup(field: 'title'|'path') {
    let index: Map<string, NoteChoice[]> | undefined;
    return (name: string) => {
      if (!index) {
        index = new Map();
        for (const note of notes) {
          const normalized = key(note[field]);
          const existing = index.get(normalized);
          if (existing) existing.push(note);
          else index.set(normalized, [note]);
        }
      }
      return index.get(key(name)) ?? [];
    };
  }
  const byName = lookup('title');
  const byPath = lookup('path');
  return (target: string) => {
    const name = target.trim();
    return (name.includes('/') ? byPath : byName)(name.replace(/^\.\//, ''));
  };
}

export function expandTemplate(source: string, title: string, now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  return source.replace(/\{\{(title|date)\}\}/g, (_, variable: string) => variable === 'title' ? title : date);
}
