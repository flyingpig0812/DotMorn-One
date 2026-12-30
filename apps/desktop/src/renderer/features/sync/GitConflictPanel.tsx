import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { attachmentType } from '../../../shared/file-management.ts';
import { useState } from 'react';
import { Check, GitMerge, X } from 'lucide-react';
import type { GitConflict } from '../../../shared/workbench.ts';

export function GitConflictPanel({
  conflict,
  busy,
  error,
  close,
  resolve,
}: {
  conflict: GitConflict;
  busy: boolean;
  error: string;
  close: () => void;
  resolve: (text: string | null, targetPath: string | null, bothPath?: string) => void;
}) {
  const choices = [
    ...new Set([conflict.oursPath, conflict.theirsPath].filter((item): item is string => Boolean(item))),
  ];
  if (!choices.length && conflict.basePath) choices.push(conflict.basePath);
  const [targetPath, setTargetPath] = useState(conflict.oursPath ?? conflict.theirsPath ?? conflict.path);
  const [text, setText] = useState<string | null>(
    conflict.current[targetPath]?.text ?? conflict.ours ?? conflict.theirs,
  );
  const [both, keep] = useState(false);
  const [copy, name] = useState(targetPath.replace(/(\.[^.]+)$/, '（传入）$1'));
  const version = (raw: string | null, missing: string) =>
    raw === null ? (
      uiLabel(missing)
    ) : !conflict.binary ? (
      raw
    ) : (
      <>
        {atob(raw).length.toLocaleString(displayLocale())} {tr('sync.bytes')}
        {attachmentType(conflict.path) === 'image' && (
          <img
            alt={tr('sync.conflictPreview')}
            style={{ maxWidth: '100%', maxHeight: 175 }}
            src={
              'data:image/' +
              conflict.path.split('.').pop()?.toLowerCase().replace('jpg', 'jpeg') +
              ';base64,' +
              raw
            }
          />
        )}
      </>
    );
  const labels = {
    content: '内容冲突',
    'rename-rename': '双方重命名',
    'rename-delete': '重命名与删除',
    'rename-modify': '重命名与修改',
    'modify-delete': '修改与删除',
    'add-add': '双方新增',
    ambiguous: '路径关系不明确',
  };
  function choosePath(next: string) {
    setTargetPath(next);
    setText(
      conflict.current[next]?.text ??
        (next === conflict.oursPath
          ? conflict.ours
          : next === conflict.theirsPath
            ? conflict.theirs
            : conflict.base),
    );
  }
  function chooseSide(side: 'ours' | 'theirs') {
    keep(false);
    const nextPath = side === 'ours' ? conflict.oursPath : conflict.theirsPath;
    const nextText = side === 'ours' ? conflict.ours : conflict.theirs;
    if (nextPath) setTargetPath(nextPath);
    setText(nextText);
  }
  return (
    <div className="modal-layer">
      <section
        className="modal git-conflict-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-conflict-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) close();
        }}
      >
        <div className="search-heading">
          <div>
            <h2 id="git-conflict-title">{tr('sync.resolveGitConflicts')}</h2>
            <p className="file-action-path">
              {uiLabel(labels[conflict.kind])} · {conflict.paths.join(' ↔ ')}
            </p>
          </div>
          <button type="button" className="icon-button" aria-label={tr('sync.closeComparison')} onClick={close} disabled={busy}>
            <X size={17} />
          </button>
        </div>
        <p className="git-conflict-help">
          {tr('sync.compareTheCommonBaseLocalAndIncoming')}
        </p>
        <div className="git-conflict-versions">
          <section>
            <h3>{tr('sync.commonBase')}</h3>
            <pre>{version(conflict.base, '双方都新增了此笔记，没有共同基准。')}</pre>
          </section>
          <section>
            <h3>{tr('sync.localVersion')}</h3>
            <pre>{version(conflict.ours, '本机版已删除此笔记。')}</pre>
            <button type="button" className="button" disabled={busy} onClick={() => chooseSide('ours')}>
              {conflict.ours === null ? tr('sync.acceptLocalDeletion') : tr('sync.useLocal')}
            </button>
          </section>
          <section>
            <h3>{tr('sync.incomingVersion')}</h3>
            <pre>{version(conflict.theirs, '传入版已删除此笔记。')}</pre>
            <button type="button" className="button" disabled={busy} onClick={() => chooseSide('theirs')}>
              {conflict.theirs === null ? tr('sync.acceptIncomingDeletion') : tr('sync.useIncoming')}
            </button>
          </section>
        </div>
        {choices.length > 1 && (
          <label className="git-conflict-target">
            {tr('sync.saveMergeTo')}
            <select value={targetPath} onChange={(event) => choosePath(event.target.value)} disabled={busy}>
              {choices.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        )}
        {conflict.ours !== null && conflict.theirs !== null && (
          <div className="inline-fields">
            <label>
              <input
                type="checkbox"
                checked={both}
                onChange={(e) => {
                  chooseSide('ours');
                  keep(e.target.checked);
                }}
              />
              {tr('sync.keepBoth')}
            </label>
            {both && (
              <>
                <input
                  className="field"
                  aria-label={tr('sync.newIncomingPath')}
                  value={copy}
                  onChange={(e) => name(e.target.value)}
                />
                <small>{tr('sync.existingLinksStillPointToTheOriginal')}</small>
              </>
            )}
          </div>
        )}
        <label htmlFor="git-merge-result">{tr('sync.mergeResult')}</label>
        {text === null && (
          <p className="git-conflict-delete-notice">
            {tr('sync.theMergeWillDeleteAllPathsIn')}
          </p>
        )}
        {conflict.binary ? (
          <div>{version(text, '选择删除')}</div>
        ) : (
          <textarea
            id="git-merge-result"
            className="git-merge-result"
            spellCheck={false}
            value={text ?? ''}
            placeholder={text === null ? tr('sync.thisNoteWillBeDeletedEnterContent') : ''}
            onChange={(event) => setText(event.target.value)}
            disabled={busy || both}
          />
        )}
        {error && (
          <p className="modal-error" role="alert">
            {uiMessage(error)}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={close} disabled={busy}>
            {tr('common.cancel')}
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => resolve(text, text === null ? null : targetPath, both ? copy : undefined)}
            disabled={busy || (both && !copy.trim())}
          >
            {busy ? <GitMerge size={15} /> : <Check size={15} />}
            {text === null ? tr('sync.deleteGroupAndStage') : tr('sync.saveGroupAndStage')}
          </button>
        </div>
      </section>
    </div>
  );
}
