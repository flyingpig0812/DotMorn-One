import { platform as hostPlatform } from '../../platform/index.ts';
import { type DraftKey } from '../../shared/drafts.ts';
import type { DesktopApi,Entry,Note } from '../../shared/contracts.ts';
import { captureEditor } from '../features/editor/EditorEntry.tsx';
import type { Theme } from '../../shared/theme.ts';
import type { WorkTab } from '../../shared/workbench.ts';


declare global {
  interface Window { desktop: DesktopApi }
}
export type Draft = {
  path: string;
  baseline: Note;
  text: string;
  editorKey: number;
  resume?: ReturnType<typeof captureEditor>;
  conflict?: Note | null;
  selection?: {anchor:number;head:number};
  recovered?: DraftKey;
  manualOnly?: boolean;
};
export const desktop = hostPlatform.desktop;
export function workspacePaths(entries: Entry[]) {
  const files = new Set<string>();
  function walk(items: Entry[]) {
    for (const item of items) {
      if (item.managed) continue;
      if (item.children) walk(item.children);
      else files.add(item.path);
    }
  }
  walk(entries);
  return files;
}
export const firstTab: WorkTab = { id: 'home:0', kind: 'home' };
export type workbenchModelProps = { initialTheme: Theme };

