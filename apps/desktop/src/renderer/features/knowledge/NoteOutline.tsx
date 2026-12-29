import { tr } from '../../../i18n/index.ts';
import { useMemo } from 'react';
import { outline, type Range } from '../editor/markdown.ts';

export default function NoteOutline({ text, jump }: { text: string; jump: (item: Range) => void }) {
  const items = useMemo(() => outline(text), [text]);
  if (!items.length) return <p className="side-empty">{tr('knowledge.headingsFromTheNoteWillAppearHere')}</p>;
  return (
    <ul className="outline-list">
      {items.map((item) => (
        <li key={item.line}>
          <button
            type="button"
            title={item.text}
            style={{ paddingLeft: 12 + Math.min(item.level - 1, 4) * 10 }}
            onClick={() => jump(item)}
          >
            {item.text}
          </button>
        </li>
      ))}
    </ul>
  );
}
