import { tr } from '../../../i18n/index.ts';
import { Columns2, Rows2, AppWindow } from 'lucide-react';
export type Side = 'right' | 'bottom' | 'window';
export type OpenPane = (path: string, side: Side) => void;
export function PaneButtons({ path, open }: { path: string; open: OpenPane }) {
  return /\.(md|canvas|base)$/i.test(path) ? (
    <>
      <button role="menuitem" onClick={() => open(path, 'right')}>
        <Columns2 />
        {tr('navigation.openToTheRight')}
      </button>
      <button role="menuitem" onClick={() => open(path, 'bottom')}>
        <Rows2 />
        {tr('navigation.openBelow')}
      </button>
      <button role="menuitem" onClick={() => open(path, 'window')}>
        <AppWindow />
        {tr('navigation.moveToNewWindow')}
      </button>
    </>
  ) : null;
}
