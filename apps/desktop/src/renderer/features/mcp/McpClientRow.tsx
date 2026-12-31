import { ChevronDown, CircleCheck, CircleAlert, Unplug, Dot } from 'lucide-react';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import type { Action, Client, Report } from '../../../shared/mcp.ts';
import { clientState, configured, eligible } from './clientStatus.ts';
import { request } from './mcpClient.ts';
import type { McpConnectionModel } from './useMcpConnection.ts';

type Props = {
  model: McpConnectionModel;
  row: Report;
  locked: boolean;
  prepare: (action: Action, names: Client[]) => void;
};

export function McpClientRow({ model, row: r, locked, prepare }: Props) {
  const { state, act, busy, show, sync, detect, expanded, open, pick, selected, pending } = model;
  const sessions = state?.policy.enabled ? (state.sessions ?? []) : [];
  const { connected, waiting, action } = clientState(r, sessions, pending);
  const Status =
    r.status === '已配置'
      ? CircleCheck
      : action === 'details' || action === 'migrate'
        ? CircleAlert
        : configured(r)
          ? Unplug
          : Dot;
  const toggle = () => open(expanded === r.name ? undefined : r.name);
  const configuring = action === 'install' || action === 'migrate';
  return (
    <div className="mcp-client">
      <div className="mcp-client-line">
        <label>
          {eligible(r) ? (
            <input
              type="checkbox"
              className="selection-check"
              aria-label={tr('mcp.selectClient', { name: r.name })}
              checked={selected.includes(r.name)}
              disabled={busy || locked || !state?.policy.enabled}
              onChange={(e) =>
                pick(e.target.checked ? [...selected, r.name] : selected.filter((n) => n !== r.name))
              }
            />
          ) : (
            <Status size={16} aria-hidden="true" className={r.status === '已配置' ? 'connected' : ''} />
          )}
          {r.name}
        </label>
        <div className="mcp-state">
          <span className={r.status === '已配置' ? 'configured' : ''}>{uiLabel(r.status)}</span>
          {connected && <span className="connected">{tr('mcp.connected')}</span>}
          {waiting && <span>{tr('mcp.awaitingReload')}</span>}
        </div>
        <button
          className="button"
          disabled={busy || (configuring && (locked || !state?.policy.enabled))}
          onClick={() => {
            if (configuring) return prepare('install', [r.name]);
            if (action === 'details') return toggle();
            void act(async () => {
              await detect();
              open(r.name);
            });
          }}
        >
          {action === 'migrate'
            ? tr('mcp.migrate')
            : action === 'check'
              ? tr('mcp.checkConfiguration')
              : action === 'details'
                ? tr('mcp.details')
                : tr('mcp.configure2')}
        </button>
        <button
          className="icon-button"
          aria-label={tr('mcp.manage') + ' ' + r.name}
          aria-expanded={expanded === r.name}
          onClick={toggle}
        >
          <ChevronDown size={15} />
        </button>
      </div>
      {expanded === r.name && r.status === '已配置 · 已停用' && <p>{tr('mcp.disabledInClient')}</p>}
      {r.status === '检测到旧版配置' && <p className="pref-help">{tr('mcp.migrationHint')}</p>}
      {expanded === r.name && (
        <>
          <p>{r.file}</p>
          <pre>{r.snippet}</pre>
          <div className="mcp-row">
            <button
              className="button"
              disabled={!state?.policy.enabled || busy}
              onClick={() =>
                act(async () => {
                  const r = await request({ op: 'test' });
                  await Promise.all([detect(), sync()]);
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
              disabled={!r.backup || busy || locked}
              onClick={() => prepare('restore', [r.name])}
            >
              {tr('mcp.restoreBackup')}
            </button>
            <button
              className="button"
              disabled={!configured(r) || busy || locked}
              onClick={() => prepare('remove', [r.name])}
            >
              {tr('mcp.removeConfiguration')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
