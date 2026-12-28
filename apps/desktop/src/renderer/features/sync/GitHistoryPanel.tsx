import { History, X } from 'lucide-react';
import type { GitHistory, GitHistoryVersion } from '../../../shared/workbench.ts';

export function GitHistoryPanel({
  file,
  history,
  version,
  busy,
  blocked,
  error,
  compare,
  load,
  close,
}: {
  file: string;
  history: GitHistory;
  version: GitHistoryVersion | null;
  busy: boolean;
  blocked: string;
  error: string;
  compare: (commit: string) => void;
  load: () => void;
  close: () => void;
}) {
  const identical = !!version && version.text === version.current.text;
  return (
    <div className="modal-layer">
      <section
        className="modal git-history-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-history-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            close();
          }
        }}
      >
        <div className="search-heading">
          <h2 id="git-history-title">
            <History size={18} />
            版本历史
          </h2>
          <button
            className="icon-button"
            type="button"
            aria-label="关闭版本历史"
            onClick={close}
            disabled={busy}
            autoFocus
          >
            <X size={17} />
          </button>
        </div>
        <p className="file-action-path">{file}</p>
        {error && (
          <p className="modal-error" role="alert">
            {error}
          </p>
        )}
        {history.entries.length ? (
          <div className="git-history-body">
            <nav className="git-history-list" aria-label="提交记录">
              {history.entries.map((entry) => (
                <button
                  type="button"
                  key={entry.commit}
                  className="knowledge-row"
                  aria-pressed={version?.entry.commit === entry.commit}
                  disabled={busy}
                  onClick={() => compare(entry.commit)}
                >
                  <span>{entry.subject || '无提交说明'}</span>
                  <small>
                    <code>{entry.commit.slice(0, 8)}</code>
                    <time dateTime={entry.date}>{new Date(entry.date).toLocaleString('zh-CN')}</time>
                  </small>
                </button>
              ))}
              {history.truncated && <p className="side-empty">已达到最近 100 条文件变更记录的显示上限。</p>}
            </nav>
            <div className="git-history-detail">
              {!version ? (
                <p className="side-empty">{busy ? '正在读取历史版本…' : '选择一条提交以比较正文。'}</p>
              ) : (
                <>
                  {version.entry.path !== file && (
                    <p className="file-action-path">提交中的路径 · {version.entry.path}</p>
                  )}
                  <div className="git-history-compare">
                    <section aria-label="历史版本">
                      <h3>
                        历史版本 <code>{version.entry.commit.slice(0, 8)}</code>
                      </h3>
                      <pre tabIndex={0} aria-label="历史版本正文">
                        {version.text}
                      </pre>
                    </section>
                    <section aria-label="磁盘中的当前版本">
                      <h3>当前磁盘版本</h3>
                      <pre tabIndex={0} aria-label="当前磁盘正文">
                        {version.current.text}
                      </pre>
                    </section>
                  </div>
                  {identical && <p className="side-empty">当前磁盘正文与该版本相同。</p>}
                </>
              )}
            </div>
          </div>
        ) : (
          <p>此笔记在当前分支没有可读取的提交记录。</p>
        )}
        {blocked && (
          <p className="side-empty" role="status">
            {blocked}
          </p>
        )}
        {version && (
          <div className="modal-actions">
            <button className="button" type="button" disabled={busy} onClick={() => compare(version.entry.commit)}>
              重新比较
            </button>
            <button
              className="button primary"
              type="button"
              disabled={busy || !!blocked || identical}
              onClick={load}
            >
              载入为草稿
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
