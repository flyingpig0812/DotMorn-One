import type { NoteChoice } from '../../../shared/contracts.ts';
import { type CanvasNode } from '../../../shared/workbench.ts';
import { type Point } from '../diagrams/DiagramViewport.tsx';

export function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (item) => item.toString(16).padStart(2, '0')).join(
    '',
  );
}
export type Drag = { id: string; x: number; y: number; start: Point; position: Point };
export type Resize = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  size: { width: number; height: number };
};
export const canvasPalette: Record<string, string> = {
  '1': '#e06c75',
  '2': '#d99b54',
  '3': '#d3bd64',
  '4': '#7db881',
  '5': '#69b5c5',
  '6': '#a98bd4',
};
export function canvasColor(value?: string) {
  return value ? (canvasPalette[value] ?? value) : undefined;
}
export function safeVaultPath(value: string) {
  return (
    Boolean(value) &&
    !value.startsWith('/') &&
    !/[\\:\u0000-\u001f]/u.test(value) &&
    value.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}
export function safeHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}
export function edgeAnchor(node: CanvasNode, side: string | undefined, fallback: string) {
  switch (side ?? fallback) {
    case 'top':
      return { x: node.x + node.width / 2, y: node.y };
    case 'bottom':
      return { x: node.x + node.width / 2, y: node.y + node.height };
    case 'left':
      return { x: node.x, y: node.y + node.height / 2 };
    default:
      return { x: node.x + node.width, y: node.y + node.height / 2 };
  }
}
export type CanvasProps = {
  focusId?: string;
  text: string;
  notes: NoteChoice[];
  disabled: boolean;
  change: (text: string) => void;
  openFile: (path: string, subpath?: string) => void;
  openLink: (url: string) => void;
  loadImage: (path: string) => Promise<string | null>;
};
