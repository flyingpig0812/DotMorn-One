import { Plug } from 'lucide-react';
import { tr } from '../../../i18n/index.ts';
import { presets, type Policy } from '../../../shared/mcp.ts';
import { request, type McpSettingsProps } from './mcpClient.ts';
import type { McpConnectionModel } from './useMcpConnection.ts';

type Props = McpSettingsProps & {
  model: McpConnectionModel;
  update: (changes: Partial<Policy>) => void;
};

export function McpServiceCard({ model, root, draft, edit, update }: Props) {
  const { state, busy, act, bump, show, set, sync } = model;
  if (!state) return null;
  const current = state.policy;
  const p = draft ?? current;
  const active = current.enabled && !!state.sessions?.length;
  return (
    <>
      <div className="mcp-head">
        <h3>
          <Plug size={17} /> {tr('mcp.mcpAiTools')}
        </h3>
        <label>
          {tr('mcp.enableService')}
          <input
            type="checkbox"
            role="switch"
            checked={p.enabled}
            disabled={!root && !p.enabled}
            onChange={(e) => update({ enabled: e.target.checked, root: e.target.checked ? root : p.root })}
          />
        </label>
      </div>
      <div className="mcp-card">
        <div className="mcp-row">
          <b className={active ? 'connected' : ''}>
            ●{' '}
            {!current.enabled
              ? tr('mcp.disabled')
              : active
                ? tr('mcp.connected')
                : state.ready
                  ? tr('mcp.enabledWaitingForConnection')
                  : tr('mcp.repairNeeded')}
          </b>
          <small>{tr('mcp.localStdio')}</small>
          <button
            className="button"
            disabled={busy || !current.enabled}
            onClick={() =>
              act(async () => {
                const result = await request({ op: 'test' });
                await sync();
                show(result.message ?? '');
              })
            }
          >
            {current.enabled && !state.ready ? tr('mcp.repairService') : tr('mcp.testService')}
          </button>
        </div>
        {current.enabled && (
          <p className="mcp-summary">
            {tr('mcp.serviceSummary', { tools: state.toolCount ?? 0, sessions: state.sessions?.length ?? 0 })}
            {active && ' · ' + [...new Set(state.sessions)].join(' · ')}
          </p>
        )}
        <p>
          {tr('mcp.authorizedVault')}　{current.root || root || tr('background.openAVaultFirst')}
        </p>
        {p.enabled && p.root !== root && root && (
          <button className="button" onClick={() => update({ root, rights: presets.read, allow: [], deny: [] })}>
            {tr('mcp.useCurrentVaultReadOnly')}
          </button>
        )}
        {draft && (
          <div className="mcp-row">
            <small>
              {tr('mcp.pendingChanges')} {draft.root !== current.root && draft.root}
            </small>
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
                  show(tr('mcp.mcpSettingsSavedSeparatelyRefreshToolsIn'));
                })
              }
            >
              {tr('mcp.applyMcpSettings')}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
