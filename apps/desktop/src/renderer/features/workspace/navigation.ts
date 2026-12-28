// Each jump belongs to a single mounted note. Keep the editor bundle lazy.
// A newer request, a tab switch or disposal invalidates the previous request.
import { useRef, useState } from 'react';

export type LineJump = { line: number; take: () => boolean };
type Target = LineJump & { root: string; group: string; key: string; path: string };

export function useLineJump() {
  const latest = useRef(0);
  const [target, show] = useState<Target>();
  function cancel() {
    latest.current++;
  }
  function request(root: string, group: string, key: string, path: string, line: number) {
    const id = ++latest.current;
    show({
      root,
      group,
      key,
      path,
      line,
      take() {
        if (latest.current !== id) return false;
        cancel();
        return true;
      },
    });
  }
  function forEditor(root: string, group: string, key: string, path: string) {
    return target && target.root === root && target.group === group && target.key === key && target.path === path
      ? target
      : undefined;
  }
  return { request, forEditor, cancel };
}

// The dialog unmounts before the physical Enter key is necessarily released.
// Keep this one key sequence out of the editor, even across a lazy mount.
// A new press always wins if the OS failed to report the previous keyup.
export function guardSearchEnter(win: Window) {
  function release() {
    win.removeEventListener('keyup', up, true);
    win.removeEventListener('keydown', down, true);
    win.removeEventListener('blur', release);
  }
  function up(event: KeyboardEvent) {
    if (event.key === 'Enter') release();
  }
  function down(event: KeyboardEvent) {
    if (event.key !== 'Enter') return;
    if (!event.repeat || event.isComposing || event.keyCode === 229) {
      release();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    navigationTrace('duplicate');
  }
  win.addEventListener('keyup', up, true);
  win.addEventListener('keydown', down, true);
  win.addEventListener('blur', release);
}

// Opt in for a single page only. No path, note, query, keypress or clipboard
// values enter this ring buffer. Never send these events to disk or a server.
type EventKind = 'request' | 'stale' | 'duplicate' | 'composition' | 'select' | 'edit' | 'draft';
type Metadata = {
  kind: EventKind;
  at: number;
  changed?: boolean;
  dirty?: boolean;
  composing?: boolean;
  focused?: boolean;
  input?: boolean;
  deletion?: boolean;
};
export function navigationTrace(kind: EventKind, flags: Omit<Metadata, 'kind' | 'at'> = {}) {
  const events = (window as Window & { __DOTMORN_NAV_TRACE__?: Metadata[] }).__DOTMORN_NAV_TRACE__;
  if (!Array.isArray(events)) return;
  if (events.length >= 64) events.splice(0, events.length - 63);
  events.push({ kind, at: Math.round(performance.now()), ...flags });
}
