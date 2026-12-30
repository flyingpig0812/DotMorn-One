import { useRef, useState, type PointerEvent } from 'react';
import { movePin, type RailId } from '../../../../shared/note-rail.ts';

type Drag = { id: RailId; startX: number; startY: number; pointer: number; moving: boolean };
type Marker = { source: RailId; target: RailId; after: boolean };

// Pointer capture also works with the native WebView drag/drop handler disabled.
// Do not let a drop on a shortcut open a file or create a new document.
export function usePinDrag(pins: RailId[], commit: (pins: RailId[]) => void) {
  const drag = useRef<Drag | null>(null);
  const [marker, mark] = useState<Marker>();
  const suppressClick = useRef(false);

  function cancel() {
    drag.current = null;
    mark(undefined);
  }

  function target(event: PointerEvent<HTMLButtonElement>) {
    const rail = event.currentTarget.closest('.rail-actions');
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-shortcut]');
    if (!row || !rail?.contains(row)) return;
    return pins.find(id => id === row.dataset.shortcut);
  }

  function handlers(id: RailId) {
    return {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (event.button !== 0 || !event.isPrimary || event.pointerType === 'touch') return;
        suppressClick.current = false;
        drag.current = { id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, moving: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const state = drag.current;
        if (!state || state.pointer !== event.pointerId) return;
        if (!state.moving && Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 6) return;
        state.moving = true;
        suppressClick.current = true;
        const to = target(event);
        if (to === marker?.target && marker?.source === id) return;
        mark(to && to !== id ? {source: id, target: to, after: pins.indexOf(to) > pins.indexOf(id)} : undefined);
      },
      onPointerUp(event: PointerEvent<HTMLButtonElement>) {
        const state = drag.current;
        if (!state || state.pointer !== event.pointerId) return;
        const to = state.moving && target(event);
        cancel();
        if (to && to !== id) commit(movePin(pins, id, pins.indexOf(to)));
      },
      onLostPointerCapture: cancel,
      onPointerCancel: cancel,
    };
  }

  return { handlers, marker, cancel, suppressClick };
}
