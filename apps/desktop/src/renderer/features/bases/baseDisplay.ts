import { tr } from '../../../i18n/index.ts';
import type { BaseGroup } from '../../../shared/bases.ts';
import type { NotePropertyValue } from '../../../shared/contracts.ts';

export function cellText(value: NotePropertyValue | null, empty = '') {
  if (value === null) return empty;
  if (Array.isArray(value)) return value.join(tr('common.listSeparator'));
  if (typeof value === 'boolean') return value ? tr('database.yes') : tr('database.no');
  return String(value);
}

// A text group can have the same name as a built-in label. Only localize typed values.
export function groupText(group: BaseGroup) {
  if (group.empty) return tr('database.unset');
  if (group.key === 'bool:true' || group.key === 'bool:false') return cellText(group.key === 'bool:true');
  return group.label;
}
