import {invoke} from '@tauri-apps/api/core';
import {boot, mobileOS} from './boot.ts';
import type {Locale} from '../i18n/detection.ts';

// Deliver the resolved UI locale in order, independently of the editor's code language.
let queue = Promise.resolve();
export function reportLocale(locale: Locale) {
  if (!boot || mobileOS) return;
  queue = queue.then(() => invoke<void>('appearance_command', {
    request: {op: 'locale', args: [locale]},
  })).catch(() => { /* A WebView without a tray can still switch the UI. */ });
  return queue;
}
