import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { TaskItem } from '../../../shared/contracts.ts';

// Each group keeps its measured height when off screen, including wrapped titles.
// A focused or dragged task must not disappear during keyboard/drag interaction.
function Page({
  items,
  render,
  first,
  list,
}: {
  items: TaskItem[];
  render: (row: TaskItem) => ReactNode;
  first: boolean;
  list: boolean;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, show] = useState(first),
    [focused, focus] = useState(false),
    [dragging, drag] = useState(false);
  const height = useRef(0);
  const mounted = visible || focused || dragging;
  useLayoutEffect(() => {
    const target = ref.current!;
    if (typeof IntersectionObserver === 'undefined') {
      show(true);
      return;
    }
    const o = new IntersectionObserver(([entry]) => show(entry.isIntersecting), { rootMargin: '640px 240px' });
    o.observe(target);
    return () => o.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!mounted) return;
    const el = ref.current!;
    const size = () => {
      if (el.offsetHeight) height.current = el.offsetHeight;
    };
    size();
    const o = new ResizeObserver(size);
    o.observe(el);
    return () => o.disconnect();
  }, [mounted]);
  const Tag = list ? 'ul' : 'div';
  return (
    <Tag
      ref={(el: HTMLElement | null) => {
        ref.current = el;
      }}
      className={list ? 'task-list' : 'task-card-page'}
      style={mounted ? { display: 'flow-root' } : { height: height.current || items.length * (list ? 66 : 130) }}
      onFocusCapture={() => focus(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focus(false);
      }}
      onDragStartCapture={() => drag(true)}
      onDragEndCapture={() => drag(false)}
    >
      {mounted && items.map(render)}
    </Tag>
  );
}
export function TaskPages({
  items,
  children,
  list = false,
}: {
  items: TaskItem[];
  children: (row: TaskItem) => ReactNode;
  list?: boolean;
}) {
  if (items.length <= 160)
    return list ? <ul className="task-list">{items.map(children)}</ul> : <>{items.map(children)}</>;
  return (
    <>
      {Array.from({ length: Math.ceil(items.length / 40) }, (_, i) => (
        <Page key={i} first={!i} items={items.slice(i * 40, i * 40 + 40)} render={children} list={list} />
      ))}
    </>
  );
}
