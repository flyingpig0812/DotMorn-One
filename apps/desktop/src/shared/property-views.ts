import type { NoteProperty, NotePropertyValue } from './contracts.ts';

export type PropertyViewSettings = {
  query: string;
  field: string;
  columns: string[] | null;
  sortField: string | null;
  descending: boolean;
};

export type SavedPropertyView = { id: string; name: string; settings: PropertyViewSettings };
export type PropertyViewState = { activeId: string | null; views: SavedPropertyView[] };
export type PropertyViewAction =
  | { kind: 'select'; id: string | null }
  | { kind: 'create'; name: string; settings: PropertyViewSettings }
  | { kind: 'update'; id: string; settings: PropertyViewSettings }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'delete'; id: string };

export const defaultPropertyView: PropertyViewSettings = {
  query: '', field: '', columns: null, sortField: null, descending: false,
};

export function samePropertyView(a: PropertyViewSettings, b: PropertyViewSettings) {
  return a.query === b.query && a.field === b.field && a.sortField === b.sortField && a.descending === b.descending &&
    (a.columns === b.columns || (a.columns !== null && b.columns !== null &&
      a.columns.length === b.columns.length && a.columns.every((field, index) => field === b.columns?.[index])));
}

const byText = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const byPath = new Intl.Collator('zh-CN', { numeric: true });

export function valueOrder(a: NotePropertyValue, b: NotePropertyValue) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  const category = (value: NotePropertyValue) => typeof value === 'number' ? 0 : typeof value === 'boolean' ? 1 : 2;
  return category(a) - category(b) || byText.compare(String(a), String(b));
}

export function propertyViewRows(records: NoteProperty[], settings: PropertyViewSettings, editingPath?: string) {
  const { query, field, sortField, descending } = settings;
  const keyword = query.trim().toLocaleLowerCase();
  const direction = descending ? -1 : 1;
  return records.filter((note) => note.path === editingPath || (
    (!field || Object.hasOwn(note.properties, field)) &&
    (!keyword || (note.path + ' ' + note.title + ' ' + Object.values(note.properties).flat().join(' '))
      .toLocaleLowerCase().includes(keyword))
  )).sort((a, b) => {
    const byTitle = byText.compare(a.title, b.title);
    const stable = byPath.compare(a.path, b.path);
    if (sortField === null) return direction * byTitle || stable;
    const left = Object.hasOwn(a.properties, sortField) ? a.properties[sortField] : undefined;
    const right = Object.hasOwn(b.properties, sortField) ? b.properties[sortField] : undefined;
    if (left === undefined || right === undefined) {
      return Number(left === undefined) - Number(right === undefined) || byTitle || stable;
    }
    return direction * valueOrder(left, right) || byTitle || stable;
  });
}
