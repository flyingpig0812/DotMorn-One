import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useState } from 'react';
import { validateNetwork, type NetworkSettings, type RouteTest } from '../../../shared/network.ts';

const modes = [
  ['auto', '自动选择（推荐）', '更新时先直连，连接失败后尝试系统代理。同步沿用各客户端的默认连接方式。'],
  ['system', '跟随系统代理', '按系统规则连接。系统指定直连的地址仍会直连。'],
  ['direct', '不使用代理', '所有请求直接连接，失败时不切换代理。'],
  ['custom', '自定义代理', '使用指定的 HTTP、HTTPS 或 SOCKS5 代理，失败时不切换直连。'],
] as const;

export function NetworkPanel({
  value,
  change,
}: {
  value: NetworkSettings;
  change: (value: NetworkSettings) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<RouteTest[]>([]);
  const [error, fail] = useState('');
  function edit(patch: Partial<NetworkSettings>) {
    setResults([]);
    fail('');
    change({ ...value, ...patch });
  }
  async function test() {
    fail('');
    setResults([]);
    try {
      validateNetwork(value);
    } catch (e) {
      fail((e as Error).message);
      return;
    }
    setBusy(true);
    try {
      setResults(await hostPlatform.sync.testNetwork(value));
    } catch {
      fail('无法完成测试，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>{tr('sync.appliesToUpdatesWebdavS3AndGit')}</p>
      <fieldset className="close-choice" disabled={busy}>
        <legend>{tr('sync.connection')}</legend>
        {modes.map(([mode, title, hint]) => (
          <label key={mode}>
            <input
              type="radio"
              name="network-mode"
              checked={value.mode === mode}
              onChange={() => edit({ mode })}
            />
            <span>
              {uiLabel(title)}
              <small>{uiLabel(hint)}</small>
            </span>
          </label>
        ))}
        {value.mode === 'custom' && (
          <label>
            {tr('sync.proxyUrl')}
            <input
              style={{ flex: 1, minWidth: 0 }}
              aria-label={tr('sync.proxyUrl')}
              placeholder="http://127.0.0.1:7890"
              value={value.proxy}
              maxLength={512}
              onChange={(e) => edit({ proxy: e.target.value })}
            />
          </label>
        )}
      </fieldset>
      {value.mode !== 'direct' && (
        <label>
          {tr('sync.bypassProxyForLocalAndLanAddresses')}
          <input
            type="checkbox"
            disabled={busy}
            checked={value.bypassLocal}
            onChange={(e) => edit({ bypassLocal: e.target.checked })}
          />
        </label>
      )}
      <h3>{tr('sync.testUpdateConnection')}</h3>
      <p>{tr('sync.checkGithubReleasesAndDownloadsWithThe')}</p>
      <button className="button" disabled={busy} onClick={test}>
        {busy ? tr('sync.testing') : tr('sync.testConnection')}
      </button>
      <div aria-live="polite">
        {error && <p role="alert">{uiMessage(error)}</p>}
        {results.map((r) => (
          <p key={r.route}>
            <strong>
              {uiLabel(r.route)} · {r.ok ? tr('sync.available') : tr('editor.failure')}
            </strong>
            （{r.ms} ms）　{uiMessage(r.detail)}
          </p>
        ))}
      </div>
    </>
  );
}
