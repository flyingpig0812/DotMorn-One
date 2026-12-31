import { tr, uiLabel } from '../../../i18n/index.ts';
import { LocationActions } from '../workspace/Workbench.tsx';
import { useState, Suspense } from 'react';
import { loadFeature } from '../../lib/lazy-load.ts';
import type { EditorView } from '@codemirror/view';
import {
  FileText,
  Star,
  BookOpen,
  Columns2,
  History,
  Code2,
  PencilLine,
  Save,
  Ellipsis,
  Check,
} from 'lucide-react';
import type { EditorMode } from '../../../shared/workbench.ts';
import { Popup } from '../../ui/Popup.tsx';

const LayoutRepair = loadFeature(() => import('./LayoutRepair.tsx').then(m => ({ default: m.LayoutRepair })));
const modes = [
  ['即时预览', PencilLine],
  ['源码', Code2],
  ['分栏', Columns2],
  ['阅读', BookOpen],
] as const;
export function NoteHeader({
  fromSelection,
  editor,
  share,
  path,
  dirty,
  busy,
  blocked,
  favorite,
  star,
  mode,
  change,
  history,
  save,
}: {
  fromSelection?: () => void;
  editor?: {current: EditorView | null};
  share?: () => void;
  path: string;
  dirty: boolean;
  busy: boolean;
  blocked: boolean;
  favorite: boolean;
  star: () => void;
  mode: EditorMode;
  change: (mode: EditorMode) => void;
  history: () => void;
  save: () => void;
}) {
  const [review, setReview] = useState<EditorView>();
  const [menu, show] = useState<{ x: number; y: number; owner: Document }>();
  const md = /\.md$/i.test(path),
    label = favorite ? tr('editor.removeBookmark') : tr('editor.addBookmark');
  const segments = path.split('/'),
    name = segments.pop()!.replace(/\.(md|canvas)$/i, '');
  return (
    <div className="note-toolbar">
      <div
        className="note-label"
        title={path}
        onContextMenu={(e) => {
          e.preventDefault();
          show({ x: e.clientX, y: e.clientY, owner: e.currentTarget.ownerDocument });
        }}
      >
        <FileText size={15} />
        {!!segments.length && <span className="note-path">{segments.join(' / ')} /</span>}
        <h1 title={path}>{name}</h1>
        {dirty && <span className="dirty-dot" aria-label={tr('editor.unsaved')} />}
      </div>
      <div className="note-actions">
        <button
          type="button"
          className="icon-button note-star"
          title={label}
          aria-label={favorite ? tr('editor.removeCurrentBookmark') : tr('editor.bookmarkCurrentNote')}
          aria-pressed={favorite}
          disabled={busy}
          onClick={star}
        >
          <Star size={17} />
        </button>
        {md && (
          <div className="segmented" aria-label={tr('editor.viewMode')}>
            {modes.map(([name, Icon]) => (
              <button
                type="button"
                key={name}
                title={uiLabel(name)}
                aria-label={uiLabel(name)}
                data-reading={name === '阅读' || undefined}
                aria-pressed={mode === name}
                onClick={() => change(name)}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>
        )}
        {md && (
          <button
            type="button"
            className="icon-button note-history"
            title={tr('editor.versionHistory')}
            aria-label={tr('editor.versionHistory')}
            disabled={busy}
            onClick={history}
          >
            <History size={17} />
          </button>
        )}
        <button
          type="button"
          className="button primary note-save"
          aria-label={tr('common.save')}
          title={tr('common.save')}
          disabled={busy || !dirty || blocked}
          onClick={save}
        >
          <Save size={16} />
          <span>{tr('common.save')}</span>
        </button>
        <button
          className="icon-button note-more"
          title={tr('editor.moreNoteActions')}
          aria-label={tr('editor.moreNoteActions')}
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            show({ x: box.right - 202, y: box.bottom + 3, owner: e.currentTarget.ownerDocument });
          }}
        >
          <Ellipsis size={17} />
        </button>
      </div>
      {review && editor?.current === review && <Suspense fallback={null}>
        <LayoutRepair view={review} blocked={busy || blocked} close={() => setReview(undefined)} />
      </Suspense>}
      {menu && (
        <Popup {...menu} title={tr('editor.noteActions')} dismiss={() => show(undefined)}>
          {md && fromSelection && (
            <button role="menuitem" disabled={busy} onClick={fromSelection}>
              {tr('editor.createTaskFromSelection')}
            </button>
          )}
          {md && editor && <button role="menuitem" data-layout-repair disabled={busy || blocked || !editor.current}
            onClick={() => { if (editor.current) setReview(editor.current); }}>
            {tr('editor.correctLayout')}
          </button>}
          {md && share && (
            <button role="menuitem" disabled={busy} onClick={share}>
              {tr('editor.printCopyExport')}
            </button>
          )}
          <LocationActions path={path} />
          <button role="menuitem" disabled={busy} onClick={star}>
            <Star />
            {label}
          </button>
          {md &&
            modes.map(([name, Icon]) => (
              <button role="menuitem" key={name} onClick={() => change(name)}>
                <Icon />
                {uiLabel(name)}
                {mode === name && <Check />}
              </button>
            ))}
          {md && (
            <button role="menuitem" disabled={busy} onClick={history}>
              <History />
              {tr('editor.versionHistory')}
            </button>
          )}
          <button role="menuitem" disabled={busy || blocked || !dirty} onClick={save}>
            <Save />
            {tr('common.save')}
          </button>
        </Popup>
      )}
    </div>
  );
}
