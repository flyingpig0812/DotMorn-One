import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Entry } from '../../../shared/contracts.ts';
import { inlineRows, windowRows } from '../../../shared/tree-window.ts';

type Targets = { active?: string; action?: string; creating?: string; reveal?: string; drag?: string };
const margin = 16;

export function useTreeWindow(entries: Entry[], targets: Targets) {
  const { active, action, creating, reveal, drag } = targets;
  const ref = useRef<HTMLUListElement>(null);
  const [focus, setFocus] = useState<string>();
  const [range, setRange] = useState({ start: 0, end: 64 });
  const pendingFocus = useRef<string | undefined>(undefined);
  const count = entries.length;
  const virtual = count > inlineRows;

  useLayoutEffect(() => {
    const list = ref.current;
    const scroll = list?.closest<HTMLElement>('.file-scroll');
    if (!virtual || !scroll || !list) return;
    const measure = () => {
      const height = parseFloat(getComputedStyle(list).getPropertyValue('--row-height')) || 34;
      const offset = scroll.getBoundingClientRect().top - list.getBoundingClientRect().top;
      // Group consecutive scroll events. The extra rows straddle both edges,
      // including transient height changes from an inline rename or create form.
      const page = Math.max(0, Math.floor(offset / height / margin) * margin);
      const start = Math.max(0, page - margin);
      const end = Math.min(count, page + Math.ceil(scroll.clientHeight / height) + 2 * margin);
      setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(scroll);
    resize.observe(list);
    scroll.addEventListener('scroll', measure, { passive: true });
    return () => {
      scroll.removeEventListener('scroll', measure);
      resize.disconnect();
    };
  }, [count, virtual]);

  const pinned = useMemo(() => {
    if (!virtual) return [];
    const paths = [active, action, creating, reveal, focus, drag].filter(Boolean);
    return [...new Set(paths)].map((path) => entries.findIndex((e) => e.path === path));
  }, [virtual, entries, active, action, creating, reveal, focus, drag]);
  const slots = useMemo(() => windowRows(count, range.start, range.end, pinned), [count, range, pinned]);

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (target) {
      pendingFocus.current = undefined;
      const button = ref.current?.querySelector<HTMLButtonElement>('[data-item="' + CSS.escape(target) + '"]');
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: 'nearest' });
    }
  }, [focus, slots]);

  function navigate(event: KeyboardEvent<HTMLUListElement>) {
    if (event.altKey || event.shiftKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const path = (event.target as HTMLElement).dataset.item;
    if (!path) return;
    const index = entries.findIndex((e) => e.path === path);
    if (index < 0) return;
    event.preventDefault();
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : index + (event.key === 'ArrowUp' ? -1 : 1);
    const target = entries[next]?.path;
    if (!target || target === path) return;
    pendingFocus.current = target;
    setFocus(target);
  }
  return { ref, slots, setFocus, navigate };
}
