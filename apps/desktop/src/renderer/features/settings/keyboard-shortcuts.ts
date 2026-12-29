import { readLocal } from '../../lib/local.ts';
import { commands } from '../../../shared/preferences.ts';
export type Keys = Record<string, string>;
export function bindings() {
  const v = readLocal<Keys>('bindings', {});
  return Object.fromEntries(
    commands.map(([id, , , def]) => [
      id,
      typeof v[id] === 'string' && (!v[id] || /^(Ctrl|Alt)\+/.test(v[id])) ? v[id] : def,
    ]),
  ) as Keys;
}
export function combo(e: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'key'>) {
  if (!e.key || (!e.ctrlKey && !e.metaKey && !e.altKey) || ['Shift', 'Alt', 'Control', 'Meta'].includes(e.key))
    return '';
  return (
    (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') +
    (e.altKey ? 'Alt+' : '') +
    (e.shiftKey ? 'Shift+' : '') +
    e.key.toUpperCase()
  );
}
export function command(e: KeyboardEvent, tasks: boolean) {
  const value = combo(e);
  if (!value) return;
  const keys = bindings();
  return commands.find(
    ([id, , scope]) => keys[id] === value && (scope === 'global' || scope === (tasks ? 'task' : 'note')),
  )?.[0];
}
