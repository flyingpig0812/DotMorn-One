import { useRef } from 'react';
import { sideWidths, type SideWidths } from '../../shared/workspace-view.ts';

type Side = keyof SideWidths;

export function SidebarGrip({
  side,
  widths,
  change,
}: {
  side: Side;
  widths: SideWidths;
  change: (widths: SideWidths, remember: boolean) => void;
}) {
  const drag = useRef<{ start: number; width: number } | null>(null);
  const sign = side === 'left' ? 1 : -1;
  const adjust = (width: number | undefined, remember = true) =>
    change(sideWidths({ ...widths, [side]: width }), remember);
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={side === 'left' ? '左侧栏宽度' : '右侧栏宽度'}
      title="拖动调整侧栏宽度，双击恢复默认"
      className={'sidebar-grip ' + side}
      onDoubleClick={() => adjust(undefined)}
      onKeyDown={(e) => {
        if (e.key === 'Home') adjust(undefined);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
          adjust(e.currentTarget.parentElement!.offsetWidth + (e.key === 'ArrowRight' ? 1 : -1) * sign * 10);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        drag.current = { start: e.clientX, width: e.currentTarget.parentElement!.offsetWidth };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
          adjust(drag.current.width + (e.clientX - drag.current.start) * sign, false);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onPointerUp={(e) => {
        const start = drag.current;
        drag.current = null;
        if (start && e.clientX !== start.start) adjust(start.width + (e.clientX - start.start) * sign);
      }}
    />
  );
}
