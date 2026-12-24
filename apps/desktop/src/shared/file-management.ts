export type MoveRequest = { from: string; folder: string; name: string };
export type MovePreview = {
  token: string;
  from: string;
  to: string;
  changes: Array<{ path: string; count: number }>;
  warnings: Array<{ path: string; line?: number; message: string }>;
};
export type TrashItem = { id: string; path: string; deletedAt: string; folder: boolean };
export type Attachment = { path: string; label: string; image: boolean };

import {group,imageFile} from './attachment-formats.ts';
export function attachmentType(file:string){return imageFile(file)?'image':group(file)?'document':null}

export function under(path: string, parent: string) {
  return path === parent || path.startsWith(parent + '/');
}