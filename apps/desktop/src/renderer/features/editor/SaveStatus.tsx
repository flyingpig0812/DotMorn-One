import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronUp, X } from 'lucide-react';
import type { AutoSave } from './auto-save.ts';
import { HistoryDiff } from '../recovery/HistoryDiff.tsx';
import { saveReason } from '../../../shared/drafts.ts';

const stamp = (time?: number) => (time ? new Date(time).toLocaleString(displayLocale(), { hour12: false }) : uiMessage('暂无记录'));

export function SaveStatus({
  auto,
  editor,
  normal,
  error,
  retry,
}: {
  auto: AutoSave;
  editor?: string;
  normal: string;
  error?: string;
  retry?: () => void;
}) {
  const status = editor ? auto.status(editor, normal) : normal;
  const time = editor && status === '已保存到本地' ? auto.savedAt(editor) : undefined;
  const detail = editor ? auto.details(editor) : undefined;
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [opened, show] = useState('');
  const [info, load] = useState<Awaited<ReturnType<typeof hostPlatform.history.saveInfo>>>();
  const [notice, warn] = useState('');
  const expanded = !!editor && opened === editor;
  useEffect(() => {
    if (!expanded || !detail) {
      show('');
      return;
    }
    let live = true;
    load(undefined);
    warn('');
    void hostPlatform.history
      .saveInfo(detail.root, detail.path)
      .then((value) => {
        if (live) load(value);
      })
      .catch((e) => {
        if (live) warn(saveReason(e));
      });
    const doc = trigger.current!.ownerDocument;
    const outside = (e: Event) => {
      if (!e.composedPath().includes(trigger.current!) && !e.composedPath().includes(panel.current!)) show('');
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        show('');
        trigger.current?.focus();
      }
    };
    doc.addEventListener('pointerdown', outside, true);
    doc.addEventListener('keydown', key, true);
    return () => {
      live = false;
      doc.removeEventListener('pointerdown', outside, true);
      doc.removeEventListener('keydown', key, true);
    };
  }, [expanded, editor, detail?.root, detail?.path, detail?.revision]);
  if (!status) return null;
  return (
    <>
      <span className={/失败|外部变更/.test(status) ? 'status-warn' : ''} role="status">
        {editor ? (
          <button
            className="save-trigger"
            ref={trigger}
            aria-label={tr('editor.saveDetails')}
            aria-expanded={expanded}
            onClick={() => show(expanded ? '' : editor)}
          >
            {status === '已保存到本地' && <Check size={14} />}
            <span>{uiMessage(status)}</span>
            {time && <time aria-label={tr('editor.lastSaveTime')}>{time}</time>}
            <ChevronUp size={12} />
          </button>
        ) : (
          uiMessage(status)
        )}
      </span>
      {expanded && detail && (
        <section className="save-detail" aria-label={tr('editor.saveDetails')} ref={panel}>
          <header>
            <strong>{tr('editor.saveDetails')}</strong>
            <button
              className="icon-button"
              aria-label={tr('editor.closeSaveDetails')}
              onClick={() => {
                show('');
                trigger.current?.focus();
              }}
            >
              <X size={15} />
            </button>
          </header>
          <div className="save-path">{detail.path}</div>
          <dl>
            <dt>{tr('editor.originalFile')}</dt>
            <dd>
              {normal}
              {detail.dirty ? ' ' + tr('editor.unsavedChanges') : ''}
            </dd>
            <dt>{tr('editor.lastSaved')}</dt>
            <dd>
              {detail.lastWrite
                ? stamp(detail.lastWrite)
                : info?.modified
                  ? stamp(info.modified) + tr('editor.diskChange')
                  : tr('editor.notSavedThisSession')}
            </dd>
            <dt>{tr('editor.localDraft')}</dt>
            <dd>
              {detail.protectedNow ? tr('editor.protected') : detail.dirty ? tr('editor.currentChangesUnprotected') : tr('editor.noDraftNeeded')}
              {detail.cacheAt ? ' · ' + stamp(detail.cacheAt) : ''}
            </dd>
            <dt>{tr('editor.fullBackup')}</dt>
            <dd>{info ? stamp(info.backup) : tr('editor.checking')}</dd>
            {info?.git && (
              <>
                <dt>Git</dt>
                <dd>{info.git}</dd>
              </>
            )}
          </dl>
          {[...new Set([error, detail.error, notice, info?.backupError])].map(
            (line) =>
              line && (
                <p className="modal-error" key={line}>
                  {uiMessage(line)}
                </p>
              ),
          )}
          {retry && (
            <button
              className="button"
              onClick={() => {
                show('');
                retry();
              }}
            >
              {tr('editor.retrySave')}
            </button>
          )}
        </section>
      )}
    </>
  );
}

export function ConflictCompare({ file, text, root }: { file: string; text: string; root: string }) {
  const [disk, compare] = useState<string>();
  const [error, warn] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="button"
        onClick={async () => {
          warn('');
          compare(undefined);
          ref.current?.showModal();
          try {
            const api = hostPlatform.desktop;
            const note = await api.read(file);
            if ((await api.indexState()).root !== root) throw Error('已切换笔记库，请重新比较。');
            if (!note) throw Error('磁盘文件已移除，请将当前内容另存为副本。');
            compare(note.text);
          } catch (e) {
            warn(saveReason(e));
          }
        }}
      >
        {tr('editor.compare')}
      </button>
      <dialog
        className="modal save-compare"
        ref={ref}
        aria-label={tr('editor.compareExternalChanges')}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header>
          <strong>{file}</strong>
          <button className="button" onClick={() => ref.current?.close()}>
            {tr('editor.closeComparison')}
          </button>
        </header>
        {disk !== undefined ? (
          <div className="draft-scroll">
            <HistoryDiff
              data={{ after: disk, before: text, changed: disk !== text }}
              left={tr('editor.diskVersion')}
              right={tr('editor.editing')}
            />
          </div>
        ) : (
          <p>{uiMessage(error) || tr('database.reading')}</p>
        )}
      </dialog>
    </>
  );
}
