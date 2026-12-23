export type MoveRequest = { from: string; folder: string; name: string };
export type MovePreview = {
  token: string;
  from: string;
  to: string;
  changes: Array<{ path: string; count: number }>;
  warnings: Array<{ path: string; line?: number; message: string }>;
};
export type TrashItem = { id: string; path: string; deletedAt: string; folder: boolean };
export type AttachmentInput = { name: string; bytes: Uint8Array };
export type Attachment = { path: string; label: string; image: boolean };

const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif']);
const documentExtensions = new Set(['pdf', 'txt', 'csv', 'json', 'zip']);

export function attachmentType(file: string) {
  const match = file.match(/\.([a-z]+)$/iu);
  const extension = match?.[1].toLowerCase() ?? '';
  return imageExtensions.has(extension) ? 'image' : documentExtensions.has(extension) ? 'document' : null;
}

export function under(path: string, parent: string) {
  return path === parent || path.startsWith(parent + '/');
}