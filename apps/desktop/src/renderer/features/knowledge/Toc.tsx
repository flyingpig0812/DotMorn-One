import { tr } from '../../../i18n/index.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Range } from '../editor/markdown.ts';
import { useMarkdown } from '../editor/MarkdownSettings.tsx';
export function Toc({ items, jump }: { items: Range[]; jump?: (line: number) => void }) {
  const [o] = useMarkdown(),
    ref = useRef<HTMLElement>(null);
  const [closed, toggle] = useState(false),
    [hidden, hide] = useState<number[]>([]),
    [current, mark] = useState(0);
  const rows = useMemo(() => {
    const omit = o.omit && items.filter((h) => h.level === 1).length === 1;
    const hs = items.filter((h) => h.level >= o.min && h.level <= o.max && !(omit && h.level === 1));
    const stack: { level: number; line: number; index: number }[] = [];
    const counts: number[] = [];
    return hs.map((h, i) => {
      while (stack.length && stack.at(-1)!.level >= h.level) stack.pop();
      counts.length = stack.length + 1;
      const number = counts[stack.length] ?? 0;
      counts[stack.length] = number + 1;
      const row = {
        ...h,
        depth: stack.length,
        number: [...stack.map((v) => v.index + 1), number + 1].join('.'),
        branch: hs[i + 1]?.level > h.level,
        hidden: o.fold && stack.some((v) => hidden.includes(v.line)),
      };
      stack.push({ level: h.level, line: h.line, index: number });
      return row;
    });
  }, [items, o.min, o.max, o.omit, o.fold, hidden]);
  useEffect(() => {
    const node = ref.current,
      host = node?.closest('.preview,.cm-scroller');
    if (!host || !o.active) return;
    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = host.getBoundingClientRect().top + 50;
        const sections = host.querySelectorAll<HTMLElement>('[data-md-line]');
        let line = 0;
        for (const el of sections) {
          if (el.closest('.dt-embed')) continue;
          if (el.getBoundingClientRect().top > top) break;
          line = Number(el.dataset.mdLine);
        }
        mark(line);
      });
    };
    run();
    host.addEventListener('scroll', run, { passive: true });
    return () => {
      host.removeEventListener('scroll', run);
      cancelAnimationFrame(frame);
    };
  }, [items, o.active]);
  return (
    <nav className="dt-toc" ref={ref} aria-label={tr('knowledge.contents')}>
      <header>
        <strong>{o.title || tr('editor.tableOfContents')}</strong>
        {o.fold && <button onClick={() => toggle(!closed)}>{closed ? tr('knowledge.expand') : tr('knowledge.collapse')}</button>}
      </header>
      {(!closed || !o.fold) &&
        (!rows.length ? (
          <small>{tr('knowledge.noHeadingsInThisRange')}</small>
        ) : (
          rows.map((h) =>
            h.hidden ? null : (
              <div key={h.line} style={{ paddingInlineStart: h.depth * 16 }}>
                {o.fold && h.branch ? (
                  <button
                    aria-label={tr('knowledge.toggleSection') + ' ' + h.text}
                    onClick={() =>
                      hide(hidden.includes(h.line) ? hidden.filter((n) => n !== h.line) : [...hidden, h.line])
                    }
                  >
                    {hidden.includes(h.line) ? '›' : '⌄'}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  aria-current={o.active && current === h.line ? 'location' : undefined}
                  onClick={() => {
                    if (jump) jump(h.line);
                    else {
                      const article = ref.current?.closest('article');
                      Array.from(article?.querySelectorAll('[data-md-line="' + h.line + '"]') ?? [])
                        .find((el) => el.closest('article') === article)
                        ?.scrollIntoView({ block: 'start' });
                    }
                  }}
                >
                  {o.number ? h.number + ' ' : ''}
                  {h.text || tr('knowledge.untitled')}
                </button>
              </div>
            ),
          )
        ))}
    </nav>
  );
}
