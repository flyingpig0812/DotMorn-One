import { formatBytes } from '../../../shared/format.ts';
import { useState } from 'react';
import { isInboxPath } from '../../../shared/contracts.ts';
import { actions, type Comparison, type Decision, type Plan, type SyncRequest } from '../../../shared/sync.ts';
import type { VaultSync } from './use-vault-sync.tsx';

const bytes = (n: number) => formatBytes(n, 'default');
export function Review({
  plan: p,
  sync,
  conflicts,
  run,
}: {
  plan: Plan;
  sync: VaultSync;
  conflicts: boolean;
  run: (kind: SyncRequest['kind'], other?: Partial<SyncRequest>) => ReturnType<VaultSync['request']>;
}) {
  const [decisions, decide] = useState<NonNullable<SyncRequest['decisions']>>({}),
    [view, show] = useState<{ path: string; data: Comparison }>();
  const [deletes, allow] = useState(false),
    [danger, confirmRisk] = useState(false),
    [visible, more] = useState(80),
    [needle, find] = useState('');
  const busy = sync.state.busy,
    issues = p.changes.filter((c) => c.kind === 'conflict');
  const hasDelete =
    !!p.deletes ||
    issues.some(
      (c) =>
        (!c.local && decisions[c.path]?.choice === 'local') ||
        (!c.remote && decisions[c.path]?.choice === 'remote'),
    );
  const all = p.changes.filter(
    (c) => (!conflicts || c.kind === 'conflict') && c.path.toLowerCase().includes(needle.toLowerCase()),
  );
  const high = p.danger || (hasDelete && issues.some((c) => !c.local || !c.remote));
  const unresolved = issues.filter((c) => !decisions[c.path]).length;
  function choice(name: string, choice: Decision, text?: string) {
    decide((old) => ({ ...old, [name]: { choice, text } }));
    allow(false);
    confirmRisk(false);
  }
  return (
    <div aria-label="变更预览">
      <h3>
        {p.first ? '首次同步预览' : '变更预览'} · {p.changes.length} 项
      </h3>
      <p>
        {Object.entries(actions)
          .map(([key, label]) => label + ' ' + p.changes.filter((i) => i.kind === key).length)
          .join('　')}
        　未变化 {p.unchanged}　已排除 {p.ignored}
      </p>
      {!!p.oversize?.length && (
        <details>
          <summary>超过 128 MiB，已跳过 {p.oversize.length} 个附件</summary>
          {p.oversize.join('、')}
        </details>
      )}
      {high && (
        <p className="risk">{p.empty ? '一端目录为空。' : '包含批量删除或删除冲突。'}请先核对目录和备份。</p>
      )}
      {p.changes.length > 8 && (
        <input
          aria-label="筛选变更"
          value={needle}
          onChange={(e) => find(e.target.value)}
          placeholder="按路径筛选"
        />
      )}
      {conflicts && !issues.length && <p>当前预览没有冲突。</p>}
      <div className="sync-list">
        {all.slice(0, visible).map((item) => {
          const name = item.path,
            conflict = item.kind === 'conflict',
            value = decisions[name],
            data = view?.path === name ? view.data : undefined;
          return (
            <div className="sync-item" key={name}>
              <strong>{actions[item.kind]}</strong>
              <span>{name}</span>
              <small>{bytes(item.size)}</small>
              {item.renamed && <p>可能已改名为 {item.renamed}</p>}
              {conflict && (
                <>
                  <div className="sync-buttons">
                    <button
                      className="button"
                      disabled={busy}
                      onClick={async () => {
                        if (data) {
                          show(undefined);
                          return;
                        }
                        const r = await run('compare', { id: p.id, path: name });
                        if (r.comparison) show({ path: name, data: r.comparison });
                      }}
                    >
                      {data ? '收起对比' : '查看对比'}
                    </button>
                    <button
                      className="button"
                      aria-pressed={value?.choice === 'local'}
                      onClick={() => choice(name, 'local')}
                    >
                      {item.local ? '保留本地' : '删除远端'}
                    </button>
                    <button
                      className="button"
                      aria-pressed={value?.choice === 'remote'}
                      onClick={() => choice(name, 'remote')}
                    >
                      {item.remote ? '保留远端' : '删除本地'}
                    </button>
                    {item.local && item.remote && !isInboxPath(name) && (
                      <button
                        className="button"
                        aria-pressed={value?.choice === 'both'}
                        onClick={() => choice(name, 'both')}
                      >
                        两份都保留
                      </button>
                    )}
                    {data?.text && (
                      <button
                        className="button"
                        aria-pressed={value?.choice === 'merge'}
                        onClick={() => choice(name, 'merge', value?.text ?? data.local ?? data.remote)}
                      >
                        手动合并
                      </button>
                    )}
                  </div>
                  {data && (
                    <>
                      {data.base !== undefined && (
                        <details>
                          <summary>上次共同版本</summary>
                          <pre>{data.base}</pre>
                        </details>
                      )}
                      <div className="sides">
                        {(['local', 'remote'] as const).map((side) => (
                          <div key={side}>
                            <small>{side === 'local' ? '本地' : '远端'}</small>
                            {data[side] === undefined ? (
                              '缺失或不支持预览'
                            ) : data.image ? (
                              <img src={data[side]} alt={side} />
                            ) : (
                              <pre>{data[side]}</pre>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                  {value?.choice === 'merge' && (
                    <textarea
                      rows={6}
                      aria-label="合并结果"
                      value={value.text}
                      onChange={(e) => choice(name, 'merge', e.target.value)}
                    />
                  )}
                </>
              )}
            </div>
          );
        })}
        {all.length > visible && (
          <button className="button" onClick={() => more(visible + 80)}>
            显示更多
          </button>
        )}
      </div>
      {hasDelete && (
        <label>
          已核对并允许本次删除
          <input type="checkbox" checked={deletes} onChange={(e) => allow(e.target.checked)} />
        </label>
      )}
      {high && (
        <label>
          已确认目标和备份，继续高风险操作
          <input type="checkbox" checked={danger} onChange={(e) => confirmRisk(e.target.checked)} />
        </label>
      )}
      <div className="sync-buttons">
        <button
          className="button primary"
          disabled={busy || !!unresolved || (hasDelete && !deletes) || (high && !danger) || conflicts}
          onClick={() => void run('apply', { id: p.id, decisions, approveDeletes: deletes, approveRisk: danger })}
        >
          确认同步全部变更
        </button>
        <small>
          {unresolved
            ? '还有 ' + unresolved + ' 个冲突'
            : conflicts
              ? '请回到配置与预览核对完整清单。'
              : '以全部预览项为准'}
        </small>
      </div>
    </div>
  );
}
