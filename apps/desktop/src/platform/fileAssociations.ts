import { invoke, isTauri } from '@tauri-apps/api/core';
import type { AssociationAction, AssociationStatus, FileType } from '../shared/file-associations.ts';

export function supportsAssociations() {
  return isTauri() && /Windows|Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent);
}

export function fileAssociations(action: AssociationAction, ext?: FileType) {
  return invoke<AssociationStatus>('work_command', {
    request: { op: 'associations', args: ext ? [action, ext] : [action] },
  });
}
