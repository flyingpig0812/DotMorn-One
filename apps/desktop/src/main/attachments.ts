import {promises as fs} from 'node:fs';
import {attachmentType} from '../shared/file-management.ts';
import {relativeTarget} from './references.ts';
import type {Vault} from './vault.ts';

export async function attachmentFile(vault: Vault, note: string, href: string) {
  const target = relativeTarget(note, href);
  if (!target || !attachmentType(target.path) || target.suffix) return null;
  const file = await vault.resolve(target.path);
  return (await fs.stat(file)).isFile() ? file : null;
}
