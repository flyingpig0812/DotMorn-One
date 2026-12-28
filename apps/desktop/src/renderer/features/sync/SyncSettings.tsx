import { downloadJson } from '../../lib/download.ts';
import { formatBytes, localDateTime } from '../../../shared/format.ts';
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { isInboxPath } from '../../../shared/contracts.ts';
import {
  actions,
  activeMode,
  defaults,
  intervalOptions,
  providers,
  remoteMode,
  scopeLabels,
  type Category,
  type Comparison,
  type Decision,
  type Log,
  type Plan,
  type Provider,
  type SyncConfig,
  type SyncKeys,
  type SyncRequest,
} from '../../../shared/sync.ts';
import type { SyncPage, VaultSync } from './use-vault-sync.tsx';

type Form = { config: SyncConfig; keys: SyncKeys };
const blank = { access: '', password: '' };
const when = (ts: number) => localDateTime(ts, '暂无', { hour12: false });
const modes = Object.keys(providers) as Provider[];
const bytes = (n: number) => formatBytes(n, 'default');

export default function SyncSettings({
  sync,
  git,
  refreshGit,
  startPage,
  form,
  edit,
  apply,
}: {
  sync: VaultSync;
  git: ReactNode;
  refreshGit: () => void;
  startPage?: SyncPage;
  form?: Form;
  edit: (f?: Form) => void;
  apply: () => Promise<boolean>;
}) {
  const [confirmation, ask] = useState<'forget' | 'reset'>();
  const { state: s, request } = sync,
    { config: c, keys } = form || { config: s.config, keys: blank };
  const [log, history] = useState<Log[]>([]),
    [page, select] = useState<SyncPage>(startPage || '同步');
  const [plan, preview] = useState<Plan>(),
    [filter, find] = useState(''),
    [folders, browse] = useState<string[]>();
  const [custom, toggle] = useState(!intervalOptions.includes(c.minutes)),
    [advanced, expand] = useState(false);
  const [notice, say] = useState('');
  const active = activeMode(c.provider),
    remote = remoteMode(c.provider),
    web = c.provider === 'webdav',
    gitMode = c.provider === 'git';
  const dirty = !!form;
  async function reload() {
    const r = await request({ kind: 'history' });
    history(r.log || []);
    preview(r.plan);
  }
  useEffect(() => {
    void reload();
  }, []);
  useEffect(() => {
    if (page === '冲突' && c.provider === 'git' && !advanced && !s.busy) {
      expand(true);
      refreshGit();
    }
  }, [page, c.provider]);
  const change = (patch: Partial<SyncConfig>) => {
    edit({ config: { ...c, ...patch }, keys });
    say('');
  };
  const key = (name: keyof SyncKeys, value: string) => edit({ config: c, keys: { ...keys, [name]: value } });
  async function run(kind: SyncRequest['kind'], other: Partial<SyncRequest> = {}) {
    say('');
    const r = await request({ kind, ...other });
    if (kind === 'browse') browse(r.folders);
    if (kind === 'test' || kind === 'browse' || kind === 'mkdir') preview(undefined);
    say(r.message);
    if (
      kind === 'preview' ||
      kind === 'apply' ||
      kind === 'reset' ||
      kind === 'forget' ||
      kind === 'pause' ||
      kind === 'resume'
    ) {
      await reload();
      if (gitMode && advanced) refreshGit();
    }
    return r;
  }
  function bool(name: keyof SyncConfig, label: string) {
    return (
      <label key={name}>
        {label}
        <input
          type="checkbox"
          checked={!!c[name]}
          disabled={s.busy}
          onChange={(e) => change({ [name]: e.target.checked })}
        />
      </label>
    );
  }
  function field(name: keyof SyncConfig, label: string, placeholder = '') {
    return (
      <label>
        {label}
        <input
          spellCheck={false}
          autoComplete="off"
          disabled={s.busy}
          value={String(c[name])}
          placeholder={placeholder}
          onChange={(e) => change({ [name]: e.target.value })}
        />
      </label>
    );
  }
  const records = log.filter((r) => !filter || r.status === filter);
  const exportLog = () => {
    downloadJson(records, 'DotMorn-One-sync-log.json');
  };
  const showPlan = plan && !dirty && page !== '记录' && !gitMode;
  const saved =
    c.provider !== s.config.provider
      ? '请输入'
      : s.saved === 'encrypted'
        ? '系统加密保存'
        : s.saved === 'session'
          ? '仅本次会话有效'
          : s.saved === 'locked'
            ? '需要重新输入'
            : '尚未保存';
  return (
    <section className="sync-body" aria-label="当前笔记库同步">
      {confirmation && (
        <ConfirmDialog
          cancel={() => ask(undefined)}
          accept={() => {
            ask(undefined);
            if (!s.busy) void run(confirmation);
          }}
        >
          {confirmation === 'forget' ? '移除本机凭据并关闭自动同步？' : '已备份并确认要重建当前目标的比较基线？'}
        </ConfirmDialog>
      )}
      <h3>当前笔记库</h3>
      <label>
        同步方式
        <select
          disabled={s.busy}
          value={c.provider}
          onChange={(e) => {
            const provider = e.target.value as Provider;
            edit(provider === s.config.provider ? undefined : { config: { ...defaults, provider }, keys: blank });
            say('');
            browse(undefined);
            expand(false);
            select('同步');
            toggle(false);
          }}
        >
          {modes.map((id) => (
            <option key={id} value={id}>
              {providers[id]}
            </option>
          ))}
        </select>
      </label>
      {c.provider === 'local' && (
        <p className="sync-note">文件仅保存在所选目录。不会连接远端，也不会自动提交文件。</p>
      )}
      {c.provider === 'external' && (
        <p className="sync-note">
          由外部客户端同步。请用 OneDrive、坚果云等客户端管理当前笔记库所在文件夹。DotMorn One
          检测本地变化并保护未保存的编辑，远端进度请在客户端查看。
        </p>
      )}
      {dirty && (
        <div className="sync-buttons">
          <button
            className="button primary"
            disabled={s.busy}
            onClick={async () => {
              if (await apply()) {
                say('');
                preview(undefined);
                browse(undefined);
                select('同步');
                await reload();
              }
            }}
          >
            应用同步设置
          </button>
          <button
            className="button"
            disabled={s.busy}
            onClick={() => {
              edit(undefined);
              say('');
              browse(undefined);
            }}
          >
            撤销更改
          </button>
        </div>
      )}
      {active && (
        <>
          {!dirty && (
            <>
              <div className="sync-buttons">
                {(['同步', '记录', '冲突'] as const).map((p) => (
                  <button
                    key={p}
                    className="button"
                    aria-pressed={page === p}
                    onClick={() => {
                      select(p);
                      void reload();
                    }}
                  >
                    {p === '同步' ? '配置与预览' : p === '记录' ? '同步记录' : '冲突处理'}
                  </button>
                ))}
              </div>
              <small>
                {c.paused ? '已暂停 · ' : ''}上次成功　{when(s.last)}
                {s.retryAt > 0 ? '　下次重试 ' + when(s.retryAt) : ''}
              </small>
              <div className="sync-buttons">
                {s.busy ? (
                  <button className="button" onClick={() => void request({ kind: 'stop' })}>
                    停止同步
                  </button>
                ) : (
                  <>
                    <button
                      className="button primary"
                      disabled={c.paused}
                      onClick={() => {
                        select('同步');
                        void run('preview');
                      }}
                    >
                      {gitMode ? '立即同步' : '预览变更'}
                    </button>
                    <button className="button" onClick={() => void run(c.paused ? 'resume' : 'pause')}>
                      {c.paused ? '继续同步' : '暂停同步'}
                    </button>
                  </>
                )}
              </div>
            </>
          )}
          <p className="sync-status-line" role="status">
            {s.progress || notice || (!dirty ? s.message : '') || '先核对设置，首次同步需要手动确认。'}
          </p>
          {page === '记录' && !dirty ? (
            <div>
              <label>
                结果筛选
                <select value={filter} onChange={(e) => find(e.target.value)}>
                  <option value="">全部</option>
                  {['成功', '待确认', '失败', '已停止'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <div className="sync-buttons">
                <button className="button" disabled={!records.length} onClick={exportLog}>
                  导出记录
                </button>
                <button
                  className="button"
                  disabled={s.busy || c.paused}
                  onClick={() => {
                    select('同步');
                    void run('preview');
                  }}
                >
                  重新尝试
                </button>
              </div>
              <small>仅本机保留 30 天，最多 300 条。记录不含地址、文件内容和凭据。</small>
              {!records.length && <p>暂无符合条件的记录。</p>}
              {records.map((r, i) => (
                <div className="sync-item" key={i}>
                  <strong>{r.status}</strong>
                  {providers[r.provider]} · {r.trigger}
                  <small>
                    {when(r.at)} · {r.elapsed} ms
                  </small>
                  <p>{r.detail}</p>
                </div>
              ))}
            </div>
          ) : (
            <>
              {showPlan && <Review key={plan.id} plan={plan} conflicts={page === '冲突'} sync={sync} run={run} />}
              {!showPlan && page === '冲突' && !gitMode && <p>暂无冲突预览，请先预览变更。</p>}
              {gitMode && (
                <>
                  <p>使用当前目录的独立 Git 仓库和本机认证。手动暂存、删除及分叉需要在高级管理中处理。</p>
                  {!dirty && (
                    <details
                      open={advanced}
                      onToggle={(e) => {
                        const value = e.currentTarget.open;
                        if (value && !advanced) refreshGit();
                        expand(value);
                      }}
                    >
                      <summary>Git 高级管理</summary>
                      {advanced && git}
                    </details>
                  )}
                  {bool('autoCommit', '同步时自动提交范围内的修改')}
                  {c.autoCommit && field('message', '提交说明', '{date} {time}')}
                </>
              )}
              {remote && page !== '冲突' && (
                <>
                  <h3>连接设置</h3>
                  {field('endpoint', '服务地址', web ? 'https://example.org/dav' : 'https://s3.example.org')}
                  {web ? (
                    field('username', '用户名')
                  ) : (
                    <>
                      {field('region', '区域')}
                      {field('bucket', '存储桶')}
                      {bool('pathStyle', '使用路径式寻址')}
                      <label>
                        访问标识
                        <input
                          type="password"
                          autoComplete="new-password"
                          placeholder={saved}
                          value={keys.access}
                          onChange={(e) => key('access', e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  <label>
                    {web ? '应用密码' : '访问密钥'}
                    <input
                      type="password"
                      autoComplete="new-password"
                      placeholder={saved}
                      value={keys.password}
                      onChange={(e) => key('password', e.target.value)}
                    />
                  </label>
                  {field('prefix', web ? '远端目录' : '对象前缀', 'DotMorn-One')}
                  <small>
                    使用专用子目录。连接测试会临时创建、读写和移除一个随机测试文件。凭据可用时由系统加密，否则仅在本次会话保留。
                  </small>
                  <div className="sync-buttons">
                    <button
                      className="button"
                      disabled={s.busy}
                      onClick={() => void run('test', { config: c, keys })}
                    >
                      测试连接
                    </button>
                    <button
                      className="button"
                      disabled={s.busy}
                      onClick={() => void run('browse', { config: c, keys })}
                    >
                      浏览子目录
                    </button>
                    <button
                      className="button"
                      disabled={s.busy || !c.prefix}
                      onClick={() => void run('mkdir', { config: c, keys })}
                    >
                      创建目录
                    </button>
                    {!dirty && s.saved !== 'none' && (
                      <button
                        className="button"
                        disabled={s.busy}
                        onClick={() => {
                          ask('forget');
                        }}
                      >
                        移除凭据
                      </button>
                    )}
                  </div>
                  {folders && (
                    <div className="sync-buttons">
                      <button
                        className="button"
                        onClick={() => {
                          change({ prefix: c.prefix.split('/').slice(0, -1).join('/') });
                          browse(undefined);
                        }}
                      >
                        上一级
                      </button>
                      {folders.map((p) => (
                        <button
                          key={p}
                          className="button"
                          onClick={() => {
                            change({ prefix: p });
                            browse(undefined);
                          }}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {page !== '冲突' && (
                <>
                  <h3>自动同步</h3>
                  {bool('auto', '启用自动同步')}
                  {c.auto && (
                    <>
                      {bool('startup', '打开笔记库时同步')}
                      <label>
                        同步间隔
                        <select
                          value={custom ? 'custom' : c.minutes}
                          onChange={(e) => {
                            toggle(e.target.value === 'custom');
                            if (e.target.value !== 'custom') change({ minutes: Number(e.target.value) });
                          }}
                        >
                          {intervalOptions.map((n) => (
                            <option key={n} value={n}>
                              {n} 分钟
                            </option>
                          ))}
                          <option value="custom">自定义</option>
                        </select>
                      </label>
                      {custom && (
                        <label>
                          分钟数
                          <input
                            type="number"
                            min={1}
                            max={1440}
                            value={c.minutes || ''}
                            onChange={(e) => change({ minutes: Number(e.target.value) })}
                          />
                        </label>
                      )}
                      {bool('onSave', '保存后同步（合并 10 秒内的修改）')}
                      {bool('onExit', '退出前等待同步')}
                      <p>
                        首次确认完成后生效。离线时按 30 秒、1 分钟、5 分钟、15
                        分钟重试。冲突、权限异常或删除需手动处理。
                      </p>
                    </>
                  )}
                  <h3>同步范围</h3>
                  <div className="sync-checks">
                    {(Object.keys(scopeLabels) as Category[])
                      .filter((k) => k !== 'extendedAssets' || !gitMode)
                      .map((k) => bool(k, scopeLabels[k]))}
                  </div>
                  <small>
                    Git 保留原同步范围。WebDAV 和 S3
                    扩展附件默认关闭，需同时勾选附件。开启前请检查私密文件并配置排除规则，首次同步请核对清单。受限脚本和宏工作簿不包含在扩展范围内。笔记内的勾选任务随笔记同步。独立任务只包括有托管标记的任务收件箱。隐藏目录、缓存和本地历史默认排除。
                  </small>
                  <label>
                    排除规则
                    <textarea
                      rows={3}
                      placeholder={'每行一个目录名、相对路径或 *.zip'}
                      value={c.ignore}
                      onChange={(e) => change({ ignore: e.target.value })}
                    />
                  </label>
                  {remote && !dirty && (
                    <details>
                      <summary>基线维护</summary>
                      <p>隔离当前同步记录中的文件比较基线，保留笔记和历史。重新比较时不会推断删除。</p>
                      <button
                        className="button"
                        disabled={s.busy}
                        onClick={() => {
                          ask('reset');
                        }}
                      >
                        重建基线
                      </button>
                    </details>
                  )}
                  {dirty && (
                    <div className="sync-buttons">
                      <button className="button" disabled={s.busy} onClick={() => void apply()}>
                        保存并返回预览
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

function Review({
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
