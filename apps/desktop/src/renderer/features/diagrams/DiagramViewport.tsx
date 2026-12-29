import { tr } from '../../../i18n/index.ts';
import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';

export type Point = { x: number; y: number };
export const origin = { x: 0, y: 0 };

export function useView() {
  const [position, setPosition] = useState<Point>(origin);
  const [scale, setScale] = useState(1);
  const pan = useRef<{ pointer: number; x: number; y: number; start: Point } | null>(null);
  return {
    position,
    scale,
    setPosition,
    zoom: (factor: number) => setScale((current) => Math.max(0.1, Math.min(3, current * factor))),
    reset: (target = 1) => {
      setPosition(origin);
      setScale(Math.max(0.1, Math.min(3, target)));
    },
    press: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || (event.target as HTMLElement).closest('[data-no-pan]')) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      pan.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: position };
    },
    move: (event: ReactPointerEvent<HTMLDivElement>) => {
      const state = pan.current;
      if (state?.pointer !== event.pointerId) return;
      setPosition({ x: state.start.x + event.clientX - state.x, y: state.start.y + event.clientY - state.y });
    },
    release: () => {
      pan.current = null;
    },
  };
}

export function DiagramView({
  view,
  children,
  label,
}: {
  view: ReturnType<typeof useView>;
  children: ReactNode;
  label: string;
}) {
  return (
    <div
      className="diagram-view"
      aria-label={label}
      onPointerDown={view.press}
      onPointerMove={view.move}
      onPointerUp={view.release}
      onPointerCancel={view.release}
      onWheel={(event) => view.zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12)}
    >
      <div
        className="diagram-world"
        style={{
          transform: 'translate(' + view.position.x + 'px,' + view.position.y + 'px) scale(' + view.scale + ')',
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function ZoomButtons({ view }: { view: ReturnType<typeof useView> }) {
  return (
    <div className="diagram-zoom">
      <button className="icon-button" aria-label={tr('files.zoomOut')} title={tr('files.zoomOut')} onClick={() => view.zoom(0.8)}>
        <Minus size={16} />
      </button>
      <span>{Math.round(view.scale * 100)}%</span>
      <button className="icon-button" aria-label={tr('files.zoomIn')} title={tr('files.zoomIn')} onClick={() => view.zoom(1.25)}>
        <Plus size={16} />
      </button>
      <button className="icon-button" aria-label={tr('editor.resetView')} title={tr('editor.resetView')} onClick={() => view.reset()}>
        <RotateCcw size={16} />
      </button>
    </div>
  );
}
