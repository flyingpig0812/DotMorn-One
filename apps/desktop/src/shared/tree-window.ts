import type { Entry } from './contracts.ts';

// Produce a single ordered sequence for all expanded folders. Applying the
// window to each folder separately still renders thousands of off-screen rows.
export function treeRows(entries: Entry[], folded?: ReadonlySet<string>) {
  const rows: Entry[] = [];
  function visit(list: Entry[]) {
    for (const item of list) {
      rows.push(item);
      if (item.children && !folded?.has(item.path)) visit(item.children);
    }
  }
  visit(entries);
  return rows;
}

export const inlineRows = 240;
export type RowSlot = number | { skip: number; start: number };

export function windowRows(total: number, start: number, end: number, pinned: number[]): RowSlot[] {
  if (total <= inlineRows) return Array.from({length:total}, (_, i) => i);
  // Keep Home/End, the active editor and action targets addressable in the DOM.
  const positions = new Set([0, total - 1, ...pinned]);
  for (let n = Math.max(0, start); n < Math.min(total,end); n++) positions.add(n);
  const slots: RowSlot[] = [];
  let from = 0;
  for (const index of [...positions].sort((a,b) => a-b)) {
    if (index < from || index >= total) continue;
    if (index > from) slots.push({skip:index-from,start:from});
    slots.push(index);
    from = index + 1;
  }
  return slots;
}

// A parent selected together with its descendants represents one operation.
// Check just the ancestor segments, even for a very large shift selection.
export function topLevelPicks(selected: string[], entries: Entry[]) {
  if (!selected.length) return [];
  const existing = new Set(entries.map(e=>e.path));
  const kept = new Set(selected.filter(path=>existing.has(path)));
  return Array.from(kept).filter(path=>{
    let pos = path.lastIndexOf('/');
    while (pos > 0) {
      if (kept.has(path.slice(0,pos))) return false;
      pos = path.lastIndexOf('/',pos-1);
    }
    return true;
  });
}
