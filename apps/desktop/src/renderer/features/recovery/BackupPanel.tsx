import { formatBytes } from '../../../shared/format.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useState } from 'react';
import { HistoryDiff } from './HistoryDiff.tsx';
import { Archive, X } from 'lucide-react';
import { retentionOptions } from '../../../shared/history.ts';
import type { BackupAction, BackupInfo, Compare } from '../../../shared/history.ts';
const size = (n: number) => formatBytes(n, 'backup');
export function BackupPanel({
  root,
  close,
  draft,
  refresh,
  filterPath = '',
  git,
}: {
  filterPath?: string;
  git?: () => void;
  root: string;
  close: () => void;
  draft: (path: string, text: string) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const [info, load] = useState<BackupInfo>(),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  const [id, pick] = useState(''),
    [file, select] = useState(''),
    [query, filter] = useState(filterPath);
  const [diff, compare] = useState<Compare[]>();
  const [preview, previewRetention] = useState<BackupInfo>();
  const record = info?.list.find((r) => r.id === id);
  async function act(input: BackupAction) {
    if (busy) return;
    wait(true);
    say('');
    try {
      const r = await hostPlatform.history.backups(root, input);
      if (input.kind === 'preview-retention') {
        previewRetention(r.info);
        return;
      }
      if (input.kind === 'retention') say('已保存保留设置，未删除任何历史。');
      previewRetention(undefined);
      load(r.info);
      compare(r.comparison);
      if (r.restored) {
        say('已恢复 ' + r.restored.join('、'));
        await refresh();
      }
      if (input.kind === 'backup') say('备份已完成。');
    } catch (e) {
      say(String(e));
      compare(undefined);
      if (input.kind === 'restore') await refresh();
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void act({ kind: 'list' });
  }, [root]);
  function restore(kind: 'copy' | 'restore') {
    if (!diff) return;
    if (
      kind === 'restore' &&
      !confirm('将按比较结果原位恢复 ' + diff.length + ' 个文件，先保留当前版本。确认恢复？')
    )
      return;
    void act({
      kind,
      id,
      paths: diff.map((c) => c.path),
      check: Object.fromEntries(diff.map((c) => [c.path, c.revision])),
    });
  }
  const stamp = (v: number) => (v ? new Date(v).toLocaleString() : '暂无');
  return (
    <div className="modal-layer">
      <section
        className="modal prefs history-panel"
        role="dialog"
        aria-modal="true"
        aria-label="本地历史与备份"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) close();
        }}
      >
        <header>
          <Archive size={17} />
          <strong>本地历史与备份</strong>
          {git && (
            <button className="button" onClick={git}>
              Git 版本历史
            </button>
          )}
          {!filterPath && (
            <button className="button" disabled={busy} onClick={close}>
              返回设置
            </button>
          )}
          <button className="icon-button" disabled={busy} aria-label="关闭历史" onClick={close}>
            <X size={16} />
          </button>
        </header>
        {info && (
          <>
            <div className="inline-fields">
              <button className="button" disabled={busy} onClick={() => act({ kind: 'choose' })}>
                选择备份目录
              </button>
              <span title={info.directory} className="workspace-name">
                {info.directory || '尚未指定'}
              </span>
              <label>
                自动备份
                <input
                  type="checkbox"
                  checked={info.auto}
                  disabled={busy || !info.directory}
                  onChange={(e) => act({ kind: 'preferences', auto: e.target.checked, days: info.days })}
                />
              </label>
              <select
                className="field"
                aria-label="备份频率"
                disabled={busy}
                value={info.days}
                onChange={(e) => act({ kind: 'preferences', auto: info.auto, days: +e.target.value })}
              >
                {[1, 3, 7].map((d) => (
                  <option key={d} value={d}>
                    每 {d} 天
                  </option>
                ))}
              </select>
              <button
                className="button primary"
                disabled={busy || !info.directory}
                onClick={() => act({ kind: 'backup' })}
              >
                立即备份
              </button>
            </div>
            <small>
              上次成功 {stamp(info.last)}　·　已记录 {info.list.length} 批　·　去重后 {size(info.usage)}
              　·　完整备份始终保留最近一次
            </small>
            <div className="inline-fields retention">
              <label>
                历史保留　
                <select
                  className="field"
                  aria-label="历史保留期限"
                  value={preview?.retention ?? info.retention}
                  disabled={busy}
                  onChange={(e) =>
                    +e.target.value === info.retention
                      ? previewRetention(undefined)
                      : act({ kind: 'preview-retention', days: +e.target.value })
                  }
                >
                  {retentionOptions.map((n) => (
                    <option key={n} value={n}>
                      {n ? n + ' 天' : '永久保留'}
                    </option>
                  ))}
                </select>
              </label>
              {preview ? (
                <>
                  <span role="status">
                    {preview.offline
                      ? '部分记录无法读取，暂时无法估算。'
                      : '预计到期 ' + preview.expired.length + ' 批，手动清理可释放 ' + size(preview.reclaim)}
                  </span>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => act({ kind: 'retention', days: preview.retention })}
                  >
                    应用期限
                  </button>
                  <button className="button" disabled={busy} onClick={() => previewRetention(undefined)}>
                    取消调整
                  </button>
                </>
              ) : (
                <small>仅标记到期，清理需再次确认。</small>
              )}
            </div>
            {!!preview?.expired.length && (
              <div className="retention-list">
                {preview.list
                  .filter((r) => preview.expired.includes(r.id))
                  .map((r) => (
                    <div key={r.id}>
                      {stamp(r.time)}　{r.reason} · {r.files.length} 个文件
                    </div>
                  ))}
              </div>
            )}
            {(info.failure || info.offline) && (
              <small className="modal-error">{info.failure || info.offline}</small>
            )}
            <div className="inline-fields">
              <input
                className="field"
                placeholder="按路径筛选记录"
                value={query}
                onChange={(e) => filter(e.target.value)}
              />
              <button
                className="button"
                disabled={busy || !!preview || !info.expired.length || !!info.offline}
                onClick={() => {
                  if (
                    confirm(
                      '清理以下 ' +
                        info.expired.length +
                        ' 批历史，预计释放 ' +
                        size(info.reclaim) +
                        '？\n' +
                        info.list
                          .filter((i) => info.expired.includes(i.id))
                          .map((i) => stamp(i.time) + ' ' + i.reason)
                          .join('\n'),
                    )
                  )
                    void act({ kind: 'clear', ids: info.expired });
                }}
              >
                查看到期项（{info.expired.length}）
              </button>
              <button className="button" disabled={busy} onClick={() => act({ kind: 'list' })}>
                刷新
              </button>
            </div>
            <div className="history-grid">
              <div>
                {info.list
                  .filter((r) => !query || r.files.some((t) => t.path.includes(query)))
                  .map((r) => (
                    <button
                      disabled={busy}
                      className="knowledge-row"
                      key={r.id}
                      aria-pressed={r.id === id}
                      onClick={() => {
                        pick(r.id);
                        select('');
                        compare(undefined);
                        say('');
                      }}
                    >
                      <span>
                        {r.reason} · {r.files.length}
                      </span>
                      <small>{stamp(r.time)}</small>
                    </button>
                  ))}
              </div>
              <div>
                {record ? (
                  <>
                    <button
                      className="button"
                      disabled={busy || !record.files.length}
                      onClick={() => {
                        select('');
                        void act({ kind: 'compare', id, paths: record.files.map((f) => f.path) });
                      }}
                    >
                      比较整批
                    </button>
                    {record.files
                      .filter((t) => !query || t.path.includes(query))
                      .map((t) => (
                        <button
                          key={t.path}
                          className="knowledge-row"
                          title={t.path}
                          aria-pressed={file === t.path}
                          disabled={busy}
                          onClick={() => {
                            select(t.path);
                            void act({ kind: 'compare', id, paths: [t.path] });
                          }}
                        >
                          {t.path}
                        </button>
                      ))}
                    <details>
                      <summary>已排除 {record.excluded.length} 项</summary>
                      {record.excluded.join('、')}
                    </details>
                  </>
                ) : (
                  <p>选择日期和变更批次</p>
                )}
              </div>
              <div>
                {diff?.map((d) => (
                  <div key={d.path}>
                    <strong>
                      {d.path} · {d.changed ? '有差异' : '相同'} · {size(d.bytes)}
                    </strong>
                    <HistoryDiff key={id + '-' + d.path + '-' + d.revision} data={d} />
                  </div>
                ))}
              </div>
            </div>
            {diff && (
              <div className="modal-actions">
                <button className="button" disabled={busy} onClick={() => restore('restore')}>
                  原位恢复
                </button>
                {file && /\.md$/i.test(file) && diff[0]?.after != null && (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={async () => {
                      try {
                        await draft(file, diff[0].after!);
                        close();
                      } catch (e) {
                        say(String(e));
                      }
                    }}
                  >
                    载入草稿
                  </button>
                )}
                <button className="button primary" disabled={busy} onClick={() => restore('copy')}>
                  恢复为副本
                </button>
              </div>
            )}
          </>
        )}
        {(busy || message) && (
          <p role="status" className="history-message">
            {busy ? '正在处理…' : message}
          </p>
        )}
      </section>
    </div>
  );
}
