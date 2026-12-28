import { useSyncExternalStore } from 'react';

let prefix = 'mynode.ui.v2.';
export function selectProfile(id: string) {
  prefix = 'mynode.ui.v2.' + id;
}
export function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(prefix + key) ?? 'null');
    if (Array.isArray(fallback)) return Array.isArray(v) ? (v as T) : fallback;
    return v != null && typeof v === typeof fallback ? v : fallback;
  } catch {
    return fallback;
  }
}
export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
    window.dispatchEvent(new Event('mynode-pref'));
    return true;
  } catch {
    return false;
  }
}
function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener('mynode-pref', notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener('mynode-pref', notify);
  };
}
export function useLocal<T>(key: string, fallback: T): [T, (value: T) => boolean] {
  useSyncExternalStore(subscribe, () => {
    try {
      return localStorage.getItem(prefix + key);
    } catch {
      return null;
    }
  });
  return [readLocal(key, fallback), (value) => writeLocal(key, value)];
}
