import {platform as hostPlatform} from '../platform/index.ts';
import { useEffect, useState } from 'react';
import { Plug, ShieldCheck, History, Monitor, RefreshCw, ChevronDown } from 'lucide-react';
import {
  grants,
  presets,
  type State,
  type Client,
  type Grant,
  type Policy,
  type Action,
  type Report,
} from '../shared/mcp.ts';
import './mcp.css';

const request = hostPlatform.integrations.mcp;
const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean);
const labels = { install: '配置', remove: '移除', restore: '恢复' };
export default function McpSettings({
  root,
  draft,
  edit,
}: {
  root: string;
  draft?: Policy;
  edit: (p?: Policy) => void;
}) {
  const [state, set] = useState<State>(),
    [rows, list] = useState<Report[]>([]),
    [selected, pick] = useState<Client[]>([]);
  const [message, show] = useState(''),
    [busy, working] = useState(false),
    [expanded, open] = useState<Client>();
  const [plan, preview] = useState<{ action: Action; rows: Report[] }>();
  const [filter, search] = useState(''),
    [result, status] = useState('');
  const [tab, page] = useState(0);
  const [reset, bump] = useState(0);
  async function act(fn: () => Promise<void>) {
    working(true);
    show('');
    try {
      await fn();
    } catch (e) {
      show((e as Error).message.replace(/^.*?Error: /, ''));
    } finally {
      working(false);
    }
  }
  const detect = async () => {
    list((await request({ op: 'detect' })).reports ?? []);
    preview(undefined);
  };
  useEffect(() => {
    let mounted = true;
    const sync = () =>
      request({ op: 'status' })
        .then((r) => {
          if (mounted) set(r);
        })
        .catch(() => show('无法读取服务状态'));
    void sync();
    const t = setInterval(sync, 5000);
    return () => {
      mounted = false;
      clearInterval(t);
    };
  }, []);
  if (!state) return <p>{message || '正在读取 MCP 设置…'}</p>;
  const current = state.policy;
  const p = draft ?? current;
  const update = (changes: Partial<Policy>) => {
    edit({ ...p, ...changes });
    preview(undefined);
    show('');
  };
  const prepare = (action: Action, names: Client[]) =>
    act(async () => {
      const r = await request({ op: 'preview', action, names });
      preview({ action, rows: r.reports ?? [] });
    });
  const apply = () =>
    act(async () => {
      if (!plan) return;
      const valid = plan.rows.filter((r) => r.token);
      const r = await request({
        op: 'apply',
        action: plan.action,
        names: valid.map((r) => r.name),
        tokens: valid.map((r) => r.token!),
      });
      const results = r.reports ?? [];
      const ok = results.filter(row => row.status === '等待重载').length;
      const unchanged = results.filter(row => row.status !== '等待重载').map(row => row.name + ' · ' + row.status);
      const done = ok ? ok + ' 个客户端已' + labels[plan.action] + '，请重启或重载客户端。' : '';
      show(done + unchanged.join('，'));
      await detect();
      pick([]);
    });
  const logs = state.logs?.filter(
    (l) =>
      (!result || l.result === result) &&
      [l.client, l.tool, l.target, l.time, new Date(l.time).toLocaleString()]
        .join(' ')
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  const active = !!state.sessions?.length && current.enabled;
  return (
    <section className="mcp">
      <div className="mcp-head">
        <h3>
          <Plug size={17} /> MCP 与 AI 工具
        </h3>
        <label>
          启用服务
          <input
            type="checkbox"
            checked={p.enabled}
            disabled={!root && !p.enabled}
            onChange={(e) => update({ enabled: e.target.checked, root: e.target.checked ? root : p.root })}
          />
        </label>
      </div>
      <div className="mcp-card">
        <div className="mcp-row">
          <b className={active ? 'connected' : ''}>
            ● {!current.enabled ? '已禁用' : active ? '已连接' : state.ready ? '已启用 · 等待连接' : '组件待修复'}
          </b>
          <small>本机 STDIO</small>
          <button
            className="button"
            disabled={busy || !current.enabled}
            onClick={() => act(async () => show((await request({ op: 'test' })).message!))}
          >
            测试服务
          </button>
        </div>
        {active && <p>{state.sessions?.join(' · ')}</p>}
        <p>授权库　{p.root || root || '请先打开笔记库'}</p>
        {p.enabled && p.root !== root && root && (
          <button className="button" onClick={() => update({ root, rights: presets.read, allow: [], deny: [] })}>
            改为授权当前库（只读）
          </button>
        )}
        {draft && (
          <div className="mcp-row">
            <small>权限修改尚未保存</small>
            <button
              className="button"
              onClick={() => {
                edit(undefined);
                bump((n) => n + 1);
              }}
            >
              撤销
            </button>
            <button
              className="button primary"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const r = await request({ op: 'save', policy: draft });
                  set(r);
                  edit(undefined);
                  show('MCP 设置已独立保存。请刷新已连接客户端的工具列表。');
                })
              }
            >
              应用 MCP 设置
            </button>
          </div>
        )}
      </div>
      <p className="pref-help">
        首次启用默认只读。AI 客户端可能将读取的内容发送给模型服务。应用 MCP 设置和确认配置会立即生效。
      </p>
      <div className="mcp-tabs">
        {[Monitor, ShieldCheck, History].map((Icon, i) => (
          <button
            className="button"
            key={i}
            aria-pressed={tab === i}
            onClick={() => {
              page(i);
              show('');
            }}
          >
            <Icon size={14} />
            {['客户端', '访问权限', '调用记录'][i]}
          </button>
        ))}
      </div>
      {message && <p role="status">{message}</p>}
      {tab === 0 ? (
        <>
          <div className="mcp-row">
            <button className="button" disabled={busy} onClick={() => act(detect)}>
              <RefreshCw size={13} />
              {rows.length ? '重新检测' : '检测客户端'}
            </button>
            {rows.length > 0 && (
              <>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => pick(rows.filter((r) => r.status === '未配置').map((r) => r.name))}
                >
                  全选未配置
                </button>
                <button
                  className="button primary"
                  disabled={!selected.length || busy || !current.enabled || !!draft}
                  onClick={() => prepare('install', selected)}
                >
                  批量配置 {selected.length || ''}
                </button>
              </>
            )}
          </div>
          {!rows.length && (
            <p>
              支持 Codex、Claude Code、Cursor、VS Code、Claude Desktop 和 Gemini
              CLI。检测只读取默认用户配置，不会自动改写文件。
            </p>
          )}
          {plan ? (
            <section className="mcp-card">
              <b>
                确认{labels[plan.action]} · {plan.rows.filter((r) => r.token).length} 项
              </b>
              <p>
                {plan.action === 'restore'
                  ? '恢复上一次操作前的文件。原先不存在的文件会移除。'
                  : '仅处理 dotmorn-one 或已有的 dottask 节点，写入前在本机加密备份。'}{' '}
                无法安全处理的项目会跳过。
              </p>
              {plan.rows.map((r) => (
                <div key={r.name}>
                  <strong>
                    {r.name} · {r.status}
                  </strong>
                  <p>{r.file}</p>
                  {r.token && plan.action !== 'restore' && <pre>{r.snippet}</pre>}
                </div>
              ))}
              <div className="mcp-row">
                <button className="button" onClick={() => preview(undefined)}>
                  返回
                </button>
                <button
                  className="button primary"
                  disabled={busy || !plan.rows.some((r) => r.token)}
                  onClick={apply}
                >
                  确认{labels[plan.action]}
                </button>
              </div>
            </section>
          ) : (
            rows.map((r) => (
              <div className="mcp-client" key={r.name}>
                <div className="mcp-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(r.name)}
                      onChange={(e) =>
                        pick(e.target.checked ? [...selected, r.name] : selected.filter((n) => n !== r.name))
                      }
                    />
                    {r.name}
                  </label>
                  <small>{r.status}</small>
                  <button
                    className="button"
                    disabled={busy || !current.enabled || !!draft}
                    onClick={() => prepare('install', [r.name])}
                  >
                    {r.status === '已配置' ? '检查配置' : '一键配置'}
                  </button>
                  <button
                    className="icon-button"
                    aria-label={'管理 ' + r.name}
                    aria-expanded={expanded === r.name}
                    onClick={() => open(expanded === r.name ? undefined : r.name)}
                  >
                    <ChevronDown size={15} />
                  </button>
                </div>
                {expanded === r.name && (
                  <>
                    <p>{r.file}</p>
                    <pre>{r.snippet}</pre>
                    <div className="mcp-row">
                      <button
                        className="button"
                        disabled={!current.enabled || busy}
                        onClick={() =>
                          act(async () => {
                            const r = await request({ op: 'test' });
                            await detect();
                            show(r.message + '。已检查并在需要时重建本地服务。');
                          })
                        }
                      >
                        修复服务
                      </button>
                      <button
                        className="button"
                        onClick={() =>
                          act(async () => {
                            await navigator.clipboard.writeText(r.snippet);
                            show('已复制 DotMorn One 配置片段');
                          })
                        }
                      >
                        复制配置
                      </button>
                      <button
                        className="button"
                        onClick={() =>
                          act(async () => {
                            await request({ op: 'folder', client: r.name });
                          })
                        }
                      >
                        打开目录
                      </button>
                      <button
                        className="button"
                        disabled={!r.backup || busy}
                        onClick={() => prepare('restore', [r.name])}
                      >
                        恢复备份
                      </button>
                      <button
                        className="button"
                        disabled={r.status !== '已配置' || busy}
                        onClick={() => prepare('remove', [r.name])}
                      >
                        移除配置
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
          <p className="pref-help">
            未检测到时可展开复制 JSON
            片段。已配置仅表示文件匹配，实际会话显示在上方。切换电脑或配置损坏时，请先测试服务再重新配置。
          </p>
        </>
      ) : tab === 1 ? (
        <>
          <div className="mcp-row">
            <button className="button" onClick={() => update({ rights: presets.read })}>
              只读模式
            </button>
            <button className="button" onClick={() => update({ rights: presets.assistant })}>
              日常助手模式
            </button>
            <small>勾选可自定义权限</small>
          </div>
          <div className="mcp-rights">
            {(Object.keys(grants) as Grant[]).map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={p.rights.includes(k)}
                  onChange={(e) =>
                    update({ rights: e.target.checked ? [...p.rights, k] : p.rights.filter((v) => v !== k) })
                  }
                />
                {grants[k]}
              </label>
            ))}
          </div>
          <p>每行一个库内相对路径，使用 / 分隔。允许列表留空表示全库，排除优先。任务权限同样受目录限制。</p>
          {(['allow', 'deny'] as const).map((k) => (
            <label key={k}>
              {k === 'allow' ? '允许目录' : '排除目录'}
              <textarea
                rows={3}
                key={p.root + k + reset}
                defaultValue={p[k].join('\n')}
                onChange={(e) => update({ [k]: lines(e.target.value) })}
              />
            </label>
          ))}
        </>
      ) : (
        <>
          <div className="mcp-row">
            <input
              placeholder="筛选工具、客户端、路径或日期"
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label="调用结果" value={result} onChange={(e) => status(e.target.value)}>
              {['', '成功', '冲突', '拒绝', '失败'].map((s) => (
                <option key={s} value={s}>
                  {s || '全部结果'}
                </option>
              ))}
            </select>
          </div>
          <p className="pref-help">本机最近 500 次调用 · 客户端名称由对方上报 · 每 5 秒刷新</p>
          {!logs?.length && <p>暂无匹配的调用记录</p>}
          {logs?.map((l, i) => (
            <div className="mcp-client" key={i}>
              <div className="mcp-row">
                <b>{l.tool}</b>
                <small>
                  {l.result} · {l.ms} ms
                </small>
              </div>
              <small>
                {new Date(l.time).toLocaleString()} · {l.client} {l.target}
              </small>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
