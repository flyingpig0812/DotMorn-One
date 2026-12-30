import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { Plug, ShieldCheck, History, Monitor, RefreshCw, ChevronDown } from 'lucide-react';
import { grants, presets, type Client, type Grant, type Policy, type Action } from '../../../shared/mcp.ts';
import './mcp.css';
import { request, lines, labels, type McpSettingsProps } from './mcpClient.ts';
import { useMcpConnection } from './useMcpConnection.ts';

export default function McpSettings(props: McpSettingsProps) {
  const mcpConnectionModel = useMcpConnection();
  const { root, draft, edit } = props;
  const {
    state,
    busy,
    act,
    show,
    bump,
    set,
    tab,
    page,
    message,
    detect,
    rows,
    pick,
    selected,
    plan,
    preview,
    expanded,
    open,
    reset,
    filter,
    search,
    result,
    status,
  } = mcpConnectionModel;
  if (!state) return <p>{uiMessage(message) || tr('mcp.readingMcpSettings')}</p>;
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
      const ok = results.filter((row) => row.status === '等待重载').length;
      const unchanged = results
        .filter((row) => row.status !== '等待重载')
        .map((row) => row.name + ' · ' + uiLabel(row.status));
      const done = ok ? tr('interfaceText.mcpChanged', {action: uiLabel(labels[plan.action]), count: ok}) : '';
      show(done + unchanged.join('，'));
      await detect();
      pick([]);
    });
  const logs = state.logs?.filter(
    (l) =>
      (!result || l.result === result) &&
      [l.client, l.tool, l.target, l.time, new Date(l.time).toLocaleString(displayLocale())]
        .join(' ')
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  const active = !!state.sessions?.length && current.enabled;
  return (
    <section className="mcp">
      <div className="mcp-head">
        <h3>
          <Plug size={17} /> {tr('mcp.mcpAiTools')}
        </h3>
        <label>
          {tr('mcp.enableService')}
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
            ● {!current.enabled ? tr('mcp.disabled') : active ? tr('mcp.connected') : state.ready ? tr('mcp.enabledWaitingForConnection') : tr('mcp.repairNeeded')}
          </b>
          <small>{tr('mcp.localStdio')}</small>
          <button
            className="button"
            disabled={busy || !current.enabled}
            onClick={() => act(async () => show((await request({ op: 'test' })).message!))}
          >
            {current.enabled && !state.ready ? tr('mcp.repairService') : tr('mcp.testService')}
          </button>
        </div>
        {active && <p>{state.sessions?.join(' · ')}</p>}
        <p>{tr('mcp.authorizedVault')}　{p.root || root || tr('background.openAVaultFirst')}</p>
        {p.enabled && p.root !== root && root && (
          <button className="button" onClick={() => update({ root, rights: presets.read, allow: [], deny: [] })}>
            {tr('mcp.useCurrentVaultReadOnly')}
          </button>
        )}
        {draft && (
          <div className="mcp-row">
            <small>{tr('mcp.unsavedPermissionChanges')}</small>
            <button
              className="button"
              onClick={() => {
                edit(undefined);
                bump((n) => n + 1);
              }}
            >
              {tr('editor.undo')}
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
              {tr('mcp.applyMcpSettings')}
            </button>
          </div>
        )}
      </div>
      <p className="pref-help">
        {tr('mcp.readOnlyByDefaultAiClientsMay')}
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
            {[tr('mcp.clients2'), tr('mcp.permissions'), tr('mcp.activityLog')][i]}
          </button>
        ))}
      </div>
      {message && <p role="status">{uiMessage(message)}</p>}
      {tab === 0 ? (
        <>
          <div className="mcp-row">
            <button className="button" disabled={busy} onClick={() => act(detect)}>
              <RefreshCw size={13} />
              {rows.length ? tr('mcp.recheck') : tr('mcp.detectClients')}
            </button>
            {rows.length > 0 && (
              <>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => pick(rows.filter((r) => r.status === '未配置').map((r) => r.name))}
                >
                  {tr('mcp.selectAllUnconfigured')}
                </button>
                <button
                  className="button primary"
                  disabled={!selected.length || busy || !current.enabled || !!draft}
                  onClick={() => prepare('install', selected)}
                >
                  {tr('mcp.configureSelected')} {selected.length || ''}
                </button>
              </>
            )}
          </div>
          {!rows.length && (
            <p>
              {tr('mcp.supportsCodexClaudeCodeCursorVsCode')}
            </p>
          )}
          {plan ? (
            <section className="mcp-card">
              <b>
                {tr('common.confirm')} {uiLabel(labels[plan.action])} · {plan.rows.filter((r) => r.token).length} {tr('editor.items')}
              </b>
              <p>
                {plan.action === 'restore'
                  ? tr('mcp.restoreFilesToTheirPreviousStateNewly')
                  : tr('mcp.onlyDotmornOneOrExistingDottaskEntries')}{' '}
                {tr('mcp.unsafeChangesAreSkipped')}
              </p>
              {plan.rows.map((r) => (
                <div key={r.name}>
                  <strong>
                    {r.name} · {uiLabel(r.status)}
                  </strong>
                  <p>{r.file}</p>
                  {r.token && plan.action !== 'restore' && <pre>{r.snippet}</pre>}
                </div>
              ))}
              <div className="mcp-row">
                <button className="button" onClick={() => preview(undefined)}>
                  {tr('mcp.back')}
                </button>
                <button
                  className="button primary"
                  disabled={busy || !plan.rows.some((r) => r.token)}
                  onClick={apply}
                >
                  {tr('common.confirm')} {uiLabel(labels[plan.action])}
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
                  <small>{uiLabel(r.status)}</small>
                  <button
                    className="button"
                    disabled={busy || !current.enabled || !!draft}
                    onClick={() => prepare('install', [r.name])}
                  >
                    {r.status === '检测到旧版配置'
                      ? tr('mcp.migrate')
                      : r.status === '已配置' || r.status === '已配置 · 已停用'
                        ? tr('mcp.checkConfiguration')
                        : tr('mcp.configure2')}
                  </button>
                  <button
                    className="icon-button"
                    aria-label={tr('mcp.manage') + ' ' + r.name}
                    aria-expanded={expanded === r.name}
                    onClick={() => open(expanded === r.name ? undefined : r.name)}
                  >
                    <ChevronDown size={15} />
                  </button>
                </div>
                {r.status === '检测到旧版配置' && <p className="pref-help">{tr('mcp.migrationHint')}</p>}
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
                            show(uiMessage(r.message) + tr('mcp.localServiceCheckedAndRebuiltIfNeeded'));
                          })
                        }
                      >
                        {tr('mcp.repairService')}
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
                        {tr('mcp.copyConfiguration')}
                      </button>
                      <button
                        className="button"
                        onClick={() =>
                          act(async () => {
                            await request({ op: 'folder', client: r.name });
                          })
                        }
                      >
                        {tr('mcp.openFolder')}
                      </button>
                      <button
                        className="button"
                        disabled={!r.backup || busy}
                        onClick={() => prepare('restore', [r.name])}
                      >
                        {tr('mcp.restoreBackup')}
                      </button>
                      <button
                        className="button"
                        disabled={r.status !== '已配置' || busy}
                        onClick={() => prepare('remove', [r.name])}
                      >
                        {tr('mcp.removeConfiguration')}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
          <p className="pref-help">
            {tr('mcp.expandToCopyAJsonSnippetIf')}
          </p>
        </>
      ) : tab === 1 ? (
        <>
          <div className="mcp-row">
            <button className="button" onClick={() => update({ rights: presets.read })}>
              {tr('mcp.readOnlyMode')}
            </button>
            <button className="button" onClick={() => update({ rights: presets.assistant })}>
              {tr('mcp.dailyAssistantMode')}
            </button>
            <small>{tr('mcp.selectToCustomizePermissions')}</small>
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
                {uiLabel(grants[k])}
              </label>
            ))}
          </div>
          <p>{tr('mcp.oneVaultRelativePathPerLineSeparated')}</p>
          {(['allow', 'deny'] as const).map((k) => (
            <label key={k}>
              {k === 'allow' ? tr('mcp.allowedFolders') : tr('mcp.excludedFolders')}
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
              placeholder={tr('mcp.filterByToolClientPathOrDate')}
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label={tr('mcp.result')} value={result} onChange={(e) => status(e.target.value)}>
              {['', '成功', '冲突', '拒绝', '失败'].map((s) => (
                <option key={s} value={s}>
                  {s || tr('mcp.allResults')}
                </option>
              ))}
            </select>
          </div>
          <p className="pref-help">{tr('mcp.last500LocalCallsClientNamesAre')}</p>
          {!logs?.length && <p>{tr('mcp.noMatchingCalls')}</p>}
          {logs?.map((l, i) => (
            <div className="mcp-client" key={i}>
              <div className="mcp-row">
                <b>{l.tool}</b>
                <small>
                  {uiLabel(l.result)} · {l.ms} ms
                </small>
              </div>
              <small>
                {new Date(l.time).toLocaleString(displayLocale())} · {l.client} {l.target}
              </small>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
