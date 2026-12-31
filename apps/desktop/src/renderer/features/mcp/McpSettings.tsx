import { displayLocale } from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { ShieldCheck, History, Monitor } from 'lucide-react';
import { grants, presets, type Grant, type Policy } from '../../../shared/mcp.ts';
import './mcp.css';
import { McpServiceCard } from './McpServiceCard.tsx';
import { McpClientList } from './McpClientList.tsx';
import { lines, type McpSettingsProps } from './mcpClient.ts';
import { useMcpConnection } from './useMcpConnection.ts';

export default function McpSettings(props: McpSettingsProps) {
  const model = useMcpConnection();
  const { draft, edit } = props;
  const { state, show, tab, page, message, preview, reset, filter, search, result, status } = model;
  if (!state) return <p>{uiMessage(message) || tr('mcp.readingMcpSettings')}</p>;
  const current = state.policy;
  const p = draft ?? current;
  const update = (changes: Partial<Policy>) => {
    edit({ ...p, ...changes });
    preview(undefined);
    show('');
  };
  const logs = state.logs?.filter(
    (l) =>
      (!result || l.result === result) &&
      [l.client, l.tool, l.target, l.time, new Date(l.time).toLocaleString(displayLocale())]
        .join(' ')
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  return (
    <section className="mcp">
      <McpServiceCard model={model} {...props} update={update} />
      <p className="pref-help">{tr('mcp.readOnlyByDefaultAiClientsMay')}</p>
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
        <McpClientList model={model} locked={!!draft} />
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
                  role="switch"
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
                  {s ? uiLabel(s) : tr('mcp.allResults')}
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
