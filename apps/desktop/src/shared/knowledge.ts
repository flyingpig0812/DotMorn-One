import type { Entry, NoteChoice } from './contracts.ts';

export function noteTitle(path: string) {
  return path.split('/').at(-1)!.replace(/\.md$/i, '');
}

export function isTemplate(path: string) {
  return /^templates\/.+\.md$/i.test(path);
}

export function noteChoices(entries: Entry[]): NoteChoice[] {
  return entries.flatMap((item) => item.children
    ? noteChoices(item.children)
    : /\.md$/i.test(item.path) ? [{ path: item.path, title: item.name }] : []);
}

const key = (name: string) => name.normalize('NFC').toLowerCase().replace(/\.md$/i, '');

export function searchText(value: string) {
  return value.normalize('NFKC').toLowerCase();
}

export function wikiResolver(notes: NoteChoice[]) {
  const byName = new Map<string, NoteChoice[]>();
  const byPath = new Map<string, NoteChoice[]>();
  for (const note of notes) {
    for (const [map, normalized] of [[byName, key(note.title)], [byPath, key(note.path)]] as const) {
      const list = map.get(normalized);
      if (list) list.push(note);
      else map.set(normalized, [note]);
    }
  }
  return (target: string) => {
    const name = target.trim();
    return (name.includes('/') ? byPath : byName).get(key(name.replace(/^\.\//, ''))) ?? [];
  };
}

export function expandTemplate(source: string, title: string, now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  return source.replace(/\{\{(title|date)\}\}/g, (_, variable: string) => variable === 'title' ? title : date);
}
