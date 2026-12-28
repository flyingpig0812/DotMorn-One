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
      missing
    ) : !conflict.binary ? (
      raw
    ) : (
      <>
        {atob(raw).length.toLocaleString()} 字节
        {attachmentType(conflict.path) === 'image' && (
          <img
            alt="冲突版本预览"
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
            <h2 id="git-conflict-title">解决 Git 冲突</h2>
            <p className="file-action-path">
              {labels[conflict.kind]} · {conflict.paths.join(' ↔ ')}
            </p>
          </div>
          <button type="button" className="icon-button" aria-label="关闭冲突对比" onClick={close} disabled={busy}>
            <X size={17} />
          </button>
        </div>
        <p className="git-conflict-help">
          比较共同基准、本机版和传入版。解决后会保留一个目标路径，并移除同组的其他冲突路径。
        </p>
        <div className="git-conflict-versions">
          <section>
            <h3>共同基准</h3>
            <pre>{version(conflict.base, '双方都新增了此笔记，没有共同基准。')}</pre>
          </section>
          <section>
            <h3>本机版</h3>
            <pre>{version(conflict.ours, '本机版已删除此笔记。')}</pre>
            <button type="button" className="button" disabled={busy} onClick={() => chooseSide('ours')}>
              {conflict.ours === null ? '采用本机删除' : '采用本机版'}
            </button>
          </section>
          <section>
            <h3>传入版</h3>
            <pre>{version(conflict.theirs, '传入版已删除此笔记。')}</pre>
            <button type="button" className="button" disabled={busy} onClick={() => chooseSide('theirs')}>
              {conflict.theirs === null ? '采用传入删除' : '采用传入版'}
            </button>
          </section>
        </div>
        {choices.length > 1 && (
          <label className="git-conflict-target">
            合并结果保存到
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
              保留双方
            </label>
            {both && (
              <>
                <input
                  className="field"
                  aria-label="传入版新路径"
                  value={copy}
                  onChange={(e) => name(e.target.value)}
                />
                <small>现有引用仍指向原路径。传入副本需另行检查引用和暂存。</small>
              </>
            )}
          </div>
        )}
        <label htmlFor="git-merge-result">合并结果</label>
        {text === null && (
          <p className="git-conflict-delete-notice">
            当前合并结果为删除。确认后会删除此冲突组中的所有路径并暂存删除记录。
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
            placeholder={text === null ? '此笔记将被删除；输入内容可改为保留文件。' : ''}
            onChange={(event) => setText(event.target.value)}
            disabled={busy || both}
          />
        )}
        {error && (
          <p className="modal-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={close} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => resolve(text, text === null ? null : targetPath, both ? copy : undefined)}
            disabled={busy || (both && !copy.trim())}
          >
            {busy ? <GitMerge size={15} /> : <Check size={15} />}
            {text === null ? '删除冲突组并暂存' : '保存并暂存冲突组'}
          </button>
        </div>
      </section>
    </div>
  );
}
