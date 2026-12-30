import {
  CalendarDays, FilePlus2, FolderSync, LayoutGrid, Link2Off, Network,
  Paperclip, ScanSearch, Table2, TableProperties, type LucideIcon,
} from 'lucide-react';
import { tr, uiLabel } from '../../../../i18n/index.ts';
import { expandTemplate } from '../../../../shared/knowledge.ts';
import { railNames, type RailId } from '../../../../shared/note-rail.ts';
import type { WorkTab } from '../../../../shared/workbench.ts';

export type NoteActions = Record<RailId, () => void>;
export const icons: Record<RailId, LucideIcon> = {
  newNote: FilePlus2, daily: CalendarDays, graph: Network, canvas: LayoutGrid, bases: Table2,
  properties: TableProperties, attachments: Paperclip, transfer: FolderSync,
  maintenance: ScanSearch, brokenLinks: Link2Off,
};

export const createIds = ['newNote', 'canvas', 'bases'] as const;
export const groups = [
  ['navigation.creationTools', createIds],
  ['navigation.organizeNotes', ['daily', 'graph', 'attachments', 'properties', 'transfer']],
  ['navigation.maintainVault', ['maintenance', 'brokenLinks']],
] as const;

export const label = (id: RailId) => uiLabel(railNames[id]);

export function actionTitle(id: RailId) {
  switch (id) {
    case 'canvas': return tr('common.newCanvas');
    case 'bases': return tr('common.newBase');
    case 'daily': return tr('interfaceText.daily');
    case 'graph': return tr('navigation.openGraphView');
    default: return label(id);
  }
}

export function activeTool(tab: WorkTab): RailId | undefined {
  switch (tab.kind) {
    case 'document':
      if (/\.canvas$/i.test(tab.path)) return 'canvas';
      if (tab.path.toLowerCase() === 'daily/' + expandTemplate('{{date}}', '') + '.md') return 'daily';
      return;
    case 'base': return 'bases';
    case 'graph': return 'graph';
    case 'properties': return 'properties';
    case 'assets': return 'attachments';
    case 'share': return 'transfer';
    case 'review': return 'maintenance';
    case 'broken-links': return 'brokenLinks';
  }
}
