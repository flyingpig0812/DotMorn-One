import { useState } from 'react';
import { ArrowDown, ArrowUp, GitBranch, RefreshCw } from 'lucide-react';
import type { GitAction, GitState } from '../../../shared/workbench.ts';

const conflictLabels = {
  content: '内容冲突',
  'rename-rename': '双方重命名',
  'rename-delete': '重命名与删除',
  'rename-modify': '重命名与修改',
  'modify-delete': '修改与删除',
  'add-add': '双方新增',
  ambiguous: '路径待核对',
};

export function GitPanel({
  root,
  clone,
  state,
  notice,
  busy,
  refresh,
  act,
  showDiff,
  openConflict,
}: {
  root: string;
  clone: (url: string) => void;
  state: GitState | null;
  notice: string;
  busy: boolean;
  refresh: () => void;
  act: (action: GitAction, value?: string) => void;
  showDiff: (file: string) => void;
  openConflict: (file: string) => void;
}) {
  const [url, edit] = useState('');
  const [message, setMessage] = useState('');
  return (
    <section className="git-panel" aria-label="Git 源码管理">
      <div className="side-heading">
        <GitBranch size={16} />
        <span>Git 源码管理</span>
        <button
          className="icon-button"
          aria-label="刷新 Git 状态"
          title="刷新 Git 状态"
          onClick={refresh}
          disabled={busy}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      <small className="git-notice" style={{ overflowWrap: 'anywhere' }}>
        {root} · {state?.upstream || '无上游分支'}
      </small>
      {state?.installed && (
        <details className="git-controls">
          <summary>远端与克隆</summary>
          <p>通过本机 Git 认证，请勿在地址中填写密码或令牌。</p>
          <input
            type="password"
            autoComplete="off"
            aria-label="仓库地址"
            placeholder="SSH 或 HTTPS 仓库地址"
            value={url}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            className="button"
            disabled={!url || busy}
            onClick={() => {
              clone(url);
              edit('');
            }}
          >
            克隆到空目录
          </button>
          {state.repository && !state.remote && (
            <button
              className="button"
              disabled={!url || busy}
              onClick={() => {
                act('connect', url);
                edit('');
              }}
            >
              关联 origin
            </button>
          )}
        </details>
      )}
      {notice && (
        <p className="git-notice" role="status">
          {notice}
        </p>
      )}
      {!state ? (
        <p className="side-empty">等待读取仓库状态。</p>
      ) : !state.installed ? (
        <p className="side-empty">需要安装本机 Git 并将它加入 PATH。</p>
      ) : !state.repository ? (
        <div className="git-controls">
          <p>请打开一个独立的 Git 笔记库，或为当前目录初始化仓库。</p>
          <button className="button" disabled={busy} onClick={() => act('initialize')}>
            初始化 Git 仓库
          </button>
        </div>
      ) : (
        <>
          <div className="git-controls">
            <div className="git-branch" title={state.upstream}>
              <GitBranch size={14} />
              <strong>{state.branch}</strong>
              <span>
                ↑ {state.ahead} ↓ {state.behind}
              </span>
            </div>
            {!state.remote && <p>尚未配置远端。配置现有 Git 远端后可推送和拉取。</p>}
            <div className="git-actions">
              <button className="button" disabled={busy || !state.upstream} onClick={() => act('pull')}>
                <ArrowDown size={14} />
                拉取
              </button>
              <button className="button" disabled={busy || !state.remote} onClick={() => act('push')}>
                <ArrowUp size={14} />
                推送
              </button>
            </div>
            <input
              aria-label="Git 提交说明"
              placeholder="提交说明"
              maxLength={1000}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
            <button
              className="button primary"
              disabled={
                busy ||
                !message.trim() ||
                !!state.conflicts.length ||
                !state.changes.some((change) => change.staged !== '.')
              }
              onClick={() => act('commit', message)}
            >
              提交暂存内容
            </button>
          </div>
          {!!state.conflicts.length && (
            <p className="git-notice">
              发现 {state.conflictGroups.length} 组冲突，共涉及 {state.conflicts.length} 个路径。
            </p>
          )}
          {!!state.conflictGroups.length && (
            <div className="git-conflict-groups" aria-label="Git 冲突组">
              {state.conflictGroups.map((group) => (
                <div className="git-conflict-group" key={group.paths.join('\0')}>
                  <div>
                    <strong>{conflictLabels[group.kind]}</strong>
                    <small>{group.paths.join(' ↔ ')}</small>
                  </div>
                  {group.resolvable ? (
                    <button className="button" disabled={busy} onClick={() => openConflict(group.path)}>
                      对比并解决
                    </button>
                  ) : (
                    <small className="git-conflict-manual">
                      无法唯一配对。请在本机 Git
                      逐一核对以上路径和三个阶段的版本，保留副本后逐项解决并暂存，再刷新状态。
                    </small>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="knowledge-heading">
            改动文件 <small>{state.changes.length}</small>
          </div>
          {!state.changes.length && <p className="side-empty">工作区干净。</p>}
          <ul className="knowledge-list git-files">
            {state.changes.map((change) => (
              <li className="git-file" key={change.path}>
                <button
                  className="knowledge-row"
                  title={change.path}
                  onClick={() => showDiff(change.path)}
                  disabled={busy}
                >
                  <span>{change.path}</span>
                  <small>
                    {change.staged}
                    {change.worktree}
                  </small>
                </button>
                <div>
                  {change.worktree !== '.' && (
                    <button
                      className="icon-button"
                      disabled={busy}
                      title={state.conflicts.includes(change.path) ? '手动暂存冲突文件' : '暂存'}
                      aria-label={
                        (state.conflicts.includes(change.path) ? '手动暂存冲突文件 ' : '暂存 ') + change.path
                      }
                      onClick={() => act('stage', change.path)}
                    >
                      +
                    </button>
                  )}
                  {change.staged !== '.' && !state.conflicts.includes(change.path) && (
                    <button
                      className="icon-button"
                      disabled={busy}
                      title="取消暂存"
                      aria-label={'取消暂存 ' + change.path}
                      onClick={() => act('unstage', change.path)}
                    >
                      −
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
