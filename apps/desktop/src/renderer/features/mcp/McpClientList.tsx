import { OtherAiTools } from './OtherAiTools.tsx';
import { RefreshCw } from 'lucide-react';
import { tr, uiLabel } from '../../../i18n/index.ts';
import type { Action, Client } from '../../../shared/mcp.ts';
import { configured, eligible } from './clientStatus.ts';
import { request, labels } from './mcpClient.ts';
import { McpClientRow } from './McpClientRow.tsx';
import type { McpConnectionModel } from './useMcpConnection.ts';

export function McpClientList({ model, locked }: { model: McpConnectionModel; locked: boolean }) {
  const { act, show, rows, busy, detect, sync, pick, selected, applied, plan, preview, state } = model;
  const available = rows.filter(eligible).map((r) => r.name);
  const disabled = busy || locked || !state?.policy.enabled;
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
      const done = ok ? tr('interfaceText.mcpChanged', { action: uiLabel(labels[plan.action]), count: ok }) : '';
      show([done, ...unchanged].filter(Boolean).join(' · '));
      applied(plan.action, results);
      await Promise.all([detect(), sync()]);
    });

  if (plan)
    return (
      <section className="mcp-card">
        <b>
          {tr('common.confirm')} {uiLabel(labels[plan.action])} · {plan.rows.filter((r) => r.token).length}{' '}
          {tr('editor.items')}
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
          <button className="button primary" disabled={busy || !plan.rows.some((r) => r.token)} onClick={apply}>
            {tr('common.confirm')} {uiLabel(labels[plan.action])}
          </button>
        </div>
      </section>
    );
  return (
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
              disabled={disabled || !available.length}
              onClick={() => pick(selected.length === available.length ? [] : available)}
            >
              {selected.length && selected.length === available.length
                ? tr('mcp.clearSelection')
                : tr('mcp.selectAllUnconfigured')}
            </button>
            <button
              className="button primary"
              disabled={!selected.length || disabled}
              onClick={() => prepare('install', selected)}
            >
              {tr('mcp.configureSelected')} {selected.length || ''}
            </button>
            <small>
              {tr('mcp.configuredCount', { count: rows.filter(configured).length, total: rows.length })}
            </small>
          </>
        )}
      </div>
      <p className="pref-help">{tr('mcp.selectionHint')}</p>
      <OtherAiTools tools={model.tools} />
      {[...rows]
        .sort((a, b) => Number(a.status === '未检测到') - Number(b.status === '未检测到'))
        .map((row) => (
          <McpClientRow key={row.name} row={row} model={model} locked={locked} prepare={prepare} />
        ))}
      <p className="pref-help">{tr('mcp.expandToCopyAJsonSnippetIf')}</p>
    </>
  );
}
