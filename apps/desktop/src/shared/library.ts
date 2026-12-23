export type AssetRule = 'Assets' | 'here' | 'named';
export type LocationRef = { file: string; line?: number; card?: string };
export type CatalogEntry = {
  path: string;
  size: number;
  modified: number;
  refs: LocationRef[];
  same?: string[];
  issue?: string;
};
export type Catalog = { files: CatalogEntry[]; uncertain: string[] };
export function assetFolder(note: string, rule: AssetRule) {
  const parts = note.split('/'),
    name = parts.pop()!.replace(/\.md$/i, '');
  if (rule === 'Assets') return 'Assets';
  if (rule === 'named') parts.push(name + '.assets');
  return parts.join('/');
}
export type ReplaceRequest =
  | {
      kind: 'preview' | 'apply';
      query: string;
      value: string;
      selected?: { path: string; revision: string }[];
    }
  | { kind: 'last' | 'undo' };
export type ReplaceResult = {
  rows: { path: string; count: number; revision: string; preview: string[] }[];
  skipped: string[];
  done: string[];
  reason?: string;
  history?: string;
};
