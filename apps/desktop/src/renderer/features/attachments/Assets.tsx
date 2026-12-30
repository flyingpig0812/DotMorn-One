import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { FileUp, LayoutGrid, List, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { group, labels, bytes, viewer } from '../../../shared/attachment-formats.ts';
import { FileIcon, referenceLabel, Thumb, sendFiles } from './attachment-ui.tsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Catalog } from '../../../shared/library.ts';
import { attachmentType } from '../../../shared/file-management.ts';
import { inspectImage } from './image-tools.ts';

function AttachmentSelect({ title, value, change, options }: {
  title: string;
  value: string;
  change: (value: string) => void;
  options: Record<string, string>;
}) {
  // A native popup can extend beyond the scrolling manager even in a narrow pane.
  return (
    <select aria-label={title} value={value} onChange={(event) => change(event.currentTarget.value)}>
      {Object.entries(options).map(([key, caption]) => (
        <option key={key} value={key}>{uiLabel(caption)}</option>
      ))}
    </select>
  );
}

export default function Assets({
  root,
  open,
}: {
  root: string;
  open: (path: string, line?: number, card?: string) => void;
}) {
  const [grid, layout] = useState(false);
  const [data, load] = useState<Catalog>(),
    [err, error] = useState(''),
    [rev, reload] = useState(0),
    [q, filter] = useState(''),
    [kind, setKind] = useState(''),
    [order, sort] = useState('size'),
    [size, min] = useState(0),
    [since, date] = useState(''),
    [refs, count] = useState(''),
    [limit, more] = useState(50);
  const [preview, view] = useState<{ file: string; data?: string }>(),
    [expanded, expand] = useState(false),
    [dragging, setDragging] = useState(false),
    [adding, setAdding] = useState(false),
    [addedCount, added] = useState<number>(),
    [message, tell] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const dragDepth = useRef(0);
  const dragTimeout = useRef<number | undefined>(undefined);
  const endDrag = useCallback(() => {
    window.clearTimeout(dragTimeout.current);
    dragDepth.current = 0;
    setDragging(false);
  }, []);
  function markDrag() {
    if (busy.current) return;
    // External sources can cancel without sending dragleave or dragend to WebView2.
    setDragging(true);
    window.clearTimeout(dragTimeout.current);
    dragTimeout.current = window.setTimeout(endDrag, 900);
  }
  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('dragend', endDrag);
    window.addEventListener('drop', endDrag);
    window.addEventListener('blur', endDrag);
    return () => {
      window.clearTimeout(dragTimeout.current);
      window.removeEventListener('dragend', endDrag);
      window.removeEventListener('drop', endDrag);
      window.removeEventListener('blur', endDrag);
    };
  }, [dragging, endDrag]);
  const filtered = !!(q || kind || refs || size || since);
  function clearFilters() {
    filter('');
    setKind('');
    count('');
    min(0);
    date('');
  }
  async function addFiles(files: File[]) {
    if (busy.current) return;
    busy.current = true;
    setAdding(true);
    added(undefined);
    tell('');
    try {
      const items = await sendFiles(root, '', files);
      added(items.length);
      reload((n) => n + 1);
    } catch (e) {
      tell(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      setAdding(false);
    }
  }
  async function previewImage(file: string) {
    view({ file });
    tell('');
    const url = await hostPlatform.desktop
      .image('root.md', file.split('/').map(encodeURIComponent).join('/'))
      .catch(() => null);
    view((current) => (current?.file === file ? { file, data: url || '' } : current));
  }
  useEffect(() => {
    view(undefined);
    more(50);
  }, [root, rev, q, kind, order, size, since, refs]);
  useEffect(() => {
    let live = true;
    load(undefined);
    error('');
    hostPlatform.desktop
      .catalog(root, true)
      .then((d) => live && load(d))
      .catch((e) => live && error(e.message));
    return () => {
      live = false;
    };
  }, [root, rev]);
  const rows = useMemo(
    () =>
      data?.files
        .filter((f) => {
          const type = attachmentType(f.path);
          return (
            type &&
            (!kind || group(f.path) === kind || (kind === 'pdf' && /\.pdf$/i.test(f.path))) &&
            f.path.toLowerCase().includes(q.toLowerCase()) &&
            f.size >= size * 1024 &&
            (!since || f.modified >= Date.parse(since + 'T00:00')) &&
            (!refs || (refs === 'same' ? !!f.same : refs === 'used' ? !!f.refs.length : !f.refs.length))
          );
        })
        .sort((a, b) =>
          order === 'name'
            ? a.path.localeCompare(b.path)
            : order === 'time'
              ? b.modified - a.modified
              : order === 'refs'
                ? b.refs.length - a.refs.length
                : b.size - a.size,
        ) ?? [],
    [data, q, kind, order, size, since, refs],
  );
  const types = useMemo(() => Object.entries(labels).map(([key, label]) => ({
    key, label, files: data?.files.filter((file) => group(file.path) === key) ?? [],
  })).filter((entry) => entry.files.length), [data]);
  const groups = new Set<string>();
  let extra = 0;
  for (const f of rows)
    if (f.same && !groups.has(f.same[0])) {
      groups.add(f.same[0]);
      extra += f.size * (f.same.length - 1);
    }
  return (
    <section
      className={'dt-page att-manager' + (dragging ? ' is-dragging' : '')}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        dragDepth.current++;
        markDrag();
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = busy.current ? 'none' : 'copy';
        markDrag();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) endDrag();
      }}
      onDrop={(event) => {
        const transfer = event.dataTransfer;
        if (!transfer.types.includes('Files')) return;
        event.preventDefault();
        endDrag();
        if (busy.current) return;
        const items = Array.from(transfer.items).filter((item) => item.kind === 'file');
        if (!transfer.files.length || items.some((item) => item.webkitGetAsEntry?.()?.isDirectory)) {
          added(undefined);
          tell(tr('files.filesOnly'));
          return;
        }
        void addFiles(Array.from(transfer.files));
      }}
    >
      {dragging && <div className="att-drop-hint" role="status">{tr('files.dropRelease')}</div>}
      <div className="att-controls">
        <div className="att-header">
          <h2>{tr('files.attachments')}</h2>
          <button onClick={() => layout(!grid)}>
            {grid ? <List size={15} /> : <LayoutGrid size={15} />}
            {grid ? tr('files.list') : tr('files.grid')}
          </button>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (files.length) void addFiles(files);
            }}
          />
          <button className="button primary" disabled={adding} onClick={() => picker.current?.click()}>
            {tr('files.addAttachment')}
          </button>
        </div>
        <div className="att-filters">
          <input
            type="search"
            className="dt-input"
            aria-label={tr('files.fileNameOrPath')}
            placeholder={tr('files.fileNameOrPath')}
            value={q}
            onChange={(event) => filter(event.currentTarget.value)}
          />
          <AttachmentSelect
            title={tr('files.attachmentType')}
            value={kind}
            change={setKind}
            options={{ '': '全部类型', ...labels, pdf: 'PDF' }}
          />
          <AttachmentSelect
            title={tr('files.references')}
            value={refs}
            change={count}
            options={{ '': '所有引用', used: '已引用', unused: '未引用候选', same: '相同内容' }}
          />
          <AttachmentSelect
            title={tr('files.sortAttachments')}
            value={order}
            change={sort}
            options={{ name: '名称', size: '最大在前', time: '最近修改', refs: '引用最多' }}
          />
          <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
            <SlidersHorizontal size={14} />
            {tr('files.moreFilters')}{!!size || since ? ' · ' + (Number(!!size) + Number(!!since)) : ''}
          </button>
          <button
            disabled={adding}
            onClick={() => {
              tell('');
              added(undefined);
              reload((n) => n + 1);
            }}
          >
            <RefreshCw size={14} />{tr('files.recheck')}
          </button>
        </div>
        {expanded && (
          <div className="att-extra">
            <label>
              {tr('files.minKib')}
              <input
                className="dt-input"
                type="number"
                min={0}
                value={size}
                onChange={(e) => min(Math.max(0, +e.target.value))}
              />
            </label>
            <label>
              {tr('files.modifiedSince')}
              <input className="dt-input" type="date" value={since} onChange={(e) => date(e.target.value)} />
            </label>
            <button disabled={!filtered} onClick={clearFilters}>{tr('files.clearFilters')}</button>
          </div>
        )}
        {!!types.length && (
          <div className="att-types">
            {types.map(({ key, label, files }) => (
              <button key={key} aria-pressed={kind === key} onClick={() => setKind(kind === key ? '' : key)}>
                {uiLabel(label)} · {files.length} · {bytes(files.reduce((n, x) => n + x.size, 0))}
              </button>
            ))}
          </div>
        )}
        {!data ? (
          <p>{uiMessage(err) || tr('files.checkingFilesAndReferences')}</p>
        ) : (
          <>
            {!!rows.length && <p className="dt-note">
              {rows.length} {tr('files.attachments3')} {bytes(rows.reduce((n, x) => n + x.size, 0))} ·{' '}
              {rows.filter((x) => !x.refs.length).length} {tr('files.possiblyUnused2')} {groups.size} {tr('files.duplicateGroupsUsingAbout')}{' '}
              {Math.ceil(extra / 1024)} {tr('files.kibReviewOnlyNoFilesWillBe')}
            </p>}
            {!!data.uncertain.length && (
              <details>
                <summary>{tr('files.found')} {data.uncertain.length} {tr('files.sourcesCouldNotBeFullyIdentifiedReview')}</summary>
                {data.uncertain.join(tr('common.listSeparator'))}
              </details>
            )}
          </>
        )}
        {message && <p role="alert">{uiMessage(message)}</p>}
        {addedCount !== undefined && (
          <p role="status">{addedCount ? tr('files.attachedCount', { count: addedCount }) : tr('files.allAttachmentsSkipped')}</p>
        )}
      </div>
      {data && (
        <div className={grid && rows.length ? 'dt-list att-tiles' : 'dt-list'}>
          {!rows.length && (filtered ? (
            <div className="att-no-results">
              {tr('files.noMatches')}
              <button onClick={clearFilters}>{tr('files.clearFilters')}</button>
            </div>
          ) : (
            <button className="att-empty" disabled={adding} onClick={() => picker.current?.click()}>
              <FileUp size={28} strokeWidth={1.6} />
              <strong>{tr('files.dropFiles')}</strong>
              <span>{tr('files.dropHint')}</span>
            </button>
          ))}
          {rows.slice(0, limit).map((f) => (
            <div key={f.path}>
              <div className="dt-row">
                {grid && viewer(f.path) === 'image' ? <Thumb path={f.path} /> : <FileIcon path={f.path} />}
                <strong>{f.path}</strong>
                <span className="dt-note">
                  {bytes(f.size)} · {new Date(f.modified).toLocaleDateString(displayLocale())}
                </span>
                <button onClick={() => open(f.path)}>{tr('files.open')}</button>
                {attachmentType(f.path) === 'image' && (
                  <button onClick={() => (preview?.file === f.path ? view(undefined) : void previewImage(f.path))}>
                    {preview?.file === f.path ? tr('files.hidePreview') : tr('files.imagePreview')}
                  </button>
                )}
                <button
                  onClick={() =>
                    void hostPlatform.vault.fileTool(root, f.path, 'reveal').catch((e) => tell(e.message))
                  }
                >
                  {tr('files.showInFolder')}
                </button>
              </div>
              {preview?.file === f.path &&
                (preview.data ? (
                  <img
                    className="asset-thumbnail"
                    onClick={(e) => inspectImage(e.currentTarget)}
                    alt={f.path}
                    src={preview.data}
                  />
                ) : (
                  <p>{preview.data === undefined ? tr('files.readingImage') : tr('files.previewUnavailable')}</p>
                ))}
              {f.issue ||
                (!f.refs.length
                  ? data.uncertain.length
                    ? tr('files.needsReview')
                    : tr('files.noKnownReferences')
                  : f.refs.map((r, i) => (
                      <button key={i} onClick={() => open(r.file, r.line, r.card)}>
                        {referenceLabel(r)}
                      </button>
                    )))}
              {f.same && <p className="dt-note">{tr('files.duplicates')}　{f.same.filter((x) => x !== f.path).join(tr('common.listSeparator'))}</p>}
            </div>
          ))}
          {limit < rows.length && <button onClick={() => more(limit + 50)}>{tr('files.showMore')}</button>}
        </div>
      )}
    </section>
  );
}
