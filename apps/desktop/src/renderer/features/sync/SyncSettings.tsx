import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { downloadJson } from '../../lib/download.ts';
import { formatBytes, localDateTime } from '../../../shared/format.ts';
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import {
  activeMode,
  defaults,
  intervalOptions,
  providers,
  remoteMode,
  scopeLabels,
  type Category,
  type Log,
  type Plan,
  type Provider,
  type SyncConfig,
  type SyncKeys,
  type SyncRequest,
} from '../../../shared/sync.ts';
import type { SyncPage, VaultSync } from './use-vault-sync.tsx';

import { Review } from './Review.tsx';
type Form = { config: SyncConfig; keys: SyncKeys };
const blank = { access: '', password: '' };
const when = (ts: number) => localDateTime(ts, tr('backup.noneYet'), { hour12: false });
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
        {uiLabel(label)}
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
        {uiLabel(label)}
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
  const saved = uiLabel(
    c.provider !== s.config.provider
      ? '请输入'
      : s.saved === 'encrypted'
        ? '系统加密保存'
        : s.saved === 'session'
          ? '仅本次会话有效'
          : s.saved === 'locked'
            ? '需要重新输入'
            : '尚未保存',
  );
  return (
    <section className="sync-body" aria-label={tr('sync.syncCurrentVault')}>
      {confirmation && (
        <ConfirmDialog
          cancel={() => ask(undefined)}
          accept={() => {
            ask(undefined);
            if (!s.busy) void run(confirmation);
          }}
        >
          {confirmation === 'forget' ? tr('sync.removeLocalCredentialsAndTurnOffAutomatic') : tr('sync.backedUpAndReadyToRebuildThe')}
        </ConfirmDialog>
      )}
      <h3>{tr('settings.currentVault')}</h3>
      <label>
        {tr('sync.syncMethod')}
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
              {uiLabel(providers[id])}
            </option>
          ))}
        </select>
      </label>
      {c.provider === 'local' && (
        <p className="sync-note">{tr('sync.filesStayInTheSelectedFolderNo')}</p>
      )}
      {c.provider === 'external' && (
        <p className="sync-note">
          {tr('sync.manageTheVaultFolderWithAnExternal')}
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
            {tr('sync.applySyncSettings')}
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
            {tr('sync.revertChanges')}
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
                    {p === '同步' ? tr('sync.configurationPreview') : p === '记录' ? tr('sync.syncHistory') : tr('sync.resolveConflicts')}
                  </button>
                ))}
              </div>
              <small>
                {c.paused ? tr('sync.paused') + ' ' : ''}{tr('backup.lastSuccessfulBackup')}　{when(s.last)}
                {s.retryAt > 0 ? ' ' + tr('sync.nextRetry') + ' ' + when(s.retryAt) : ''}
              </small>
              <div className="sync-buttons">
                {s.busy ? (
                  <button className="button" onClick={() => void request({ kind: 'stop' })}>
                    {tr('sync.stopSync')}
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
                      {gitMode ? tr('sync.syncNow') : tr('search.previewChanges')}
                    </button>
                    <button className="button" onClick={() => void run(c.paused ? 'resume' : 'pause')}>
                      {c.paused ? tr('sync.resumeSync') : tr('sync.pauseSync')}
                    </button>
                  </>
                )}
              </div>
            </>
          )}
          <p className="sync-status-line" role="status">
            {uiMessage(s.progress) || uiMessage(notice) || (!dirty ? uiMessage(s.message) : '') || tr('sync.checkSettingsFirstTheFirstSyncRequires')}
          </p>
          {page === '记录' && !dirty ? (
            <div>
              <label>
                {tr('sync.filterResults')}
                <select value={filter} onChange={(e) => find(e.target.value)}>
                  <option value="">{tr('knowledge.all')}</option>
                  {['成功', '待确认', '失败', '已停止'].map((v) => (
                    <option key={v} value={v}>{uiLabel(v)}</option>
                  ))}
                </select>
              </label>
              <div className="sync-buttons">
                <button className="button" disabled={!records.length} onClick={exportLog}>
                  {tr('sync.exportLog')}
                </button>
                <button
                  className="button"
                  disabled={s.busy || c.paused}
                  onClick={() => {
                    select('同步');
                    void run('preview');
                  }}
                >
                  {tr('sync.tryAgain')}
                </button>
              </div>
              <small>{tr('sync.storedLocallyFor30DaysUpTo')}</small>
              {!records.length && <p>{tr('sync.noMatchingRecords')}</p>}
              {records.map((r, i) => (
                <div className="sync-item" key={i}>
                  <strong>{uiLabel(r.status)}</strong>
                  {uiLabel(providers[r.provider])} · {uiLabel(r.trigger)}
                  <small>
                    {when(r.at)} · {r.elapsed} ms
                  </small>
                  <p>{uiMessage(r.detail)}</p>
                </div>
              ))}
            </div>
          ) : (
            <>
              {showPlan && <Review key={plan.id} plan={plan} conflicts={page === '冲突'} sync={sync} run={run} />}
              {!showPlan && page === '冲突' && !gitMode && <p>{tr('sync.previewChangesToSeeConflicts')}</p>}
              {gitMode && (
                <>
                  <p>{tr('sync.useThisFolderSGitRepositoryAnd')}</p>
                  {!dirty && (
                    <details
                      open={advanced}
                      onToggle={(e) => {
                        const value = e.currentTarget.open;
                        if (value && !advanced) refreshGit();
                        expand(value);
                      }}
                    >
                      <summary>{tr('sync.advancedGit')}</summary>
                      {advanced && git}
                    </details>
                  )}
                  {bool('autoCommit', '同步时自动提交范围内的修改')}
                  {c.autoCommit && field('message', '提交说明', '{date} {time}')}
                </>
              )}
              {remote && page !== '冲突' && (
                <>
                  <h3>{tr('sync.connectionSettings')}</h3>
                  {field('endpoint', '服务地址', web ? 'https://example.org/dav' : 'https://s3.example.org')}
                  {web ? (
                    field('username', '用户名')
                  ) : (
                    <>
                      {field('region', '区域')}
                      {field('bucket', '存储桶')}
                      {bool('pathStyle', '使用路径式寻址')}
                      <label>
                        {tr('sync.accessId')}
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
                    {web ? tr('sync.appPassword') : tr('sync.secretKey')}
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
                    {tr('sync.useADedicatedSubfolderTestingTemporarilyCreates')}
                  </small>
                  <div className="sync-buttons">
                    <button
                      className="button"
                      disabled={s.busy}
                      onClick={() => void run('test', { config: c, keys })}
                    >
                      {tr('sync.testConnection')}
                    </button>
                    <button
                      className="button"
                      disabled={s.busy}
                      onClick={() => void run('browse', { config: c, keys })}
                    >
                      {tr('sync.browseSubfolders')}
                    </button>
                    <button
                      className="button"
                      disabled={s.busy || !c.prefix}
                      onClick={() => void run('mkdir', { config: c, keys })}
                    >
                      {tr('sync.createFolder')}
                    </button>
                    {!dirty && s.saved !== 'none' && (
                      <button
                        className="button"
                        disabled={s.busy}
                        onClick={() => {
                          ask('forget');
                        }}
                      >
                        {tr('sync.removeCredentials')}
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
                        {tr('sync.parentFolder')}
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
                  <h3>{tr('sync.automaticSync')}</h3>
                  {bool('auto', '启用自动同步')}
                  {c.auto && (
                    <>
                      {bool('startup', '打开笔记库时同步')}
                      <label>
                        {tr('sync.syncInterval')}
                        <select
                          value={custom ? 'custom' : c.minutes}
                          onChange={(e) => {
                            toggle(e.target.value === 'custom');
                            if (e.target.value !== 'custom') change({ minutes: Number(e.target.value) });
                          }}
                        >
                          {intervalOptions.map((n) => (
                            <option key={n} value={n}>
                              {n} {tr('sync.minutes')}
                            </option>
                          ))}
                          <option value="custom">{tr('canvas.custom')}</option>
                        </select>
                      </label>
                      {custom && (
                        <label>
                          {tr('sync.minutes2')}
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
                        {tr('sync.startsAfterTheFirstConfirmationOfflineRetries')}
                      </p>
                    </>
                  )}
                  <h3>{tr('sync.syncScope')}</h3>
                  <div className="sync-checks">
                    {(Object.keys(scopeLabels) as Category[])
                      .filter((k) => k !== 'extendedAssets' || !gitMode)
                      .map((k) => bool(k, scopeLabels[k]))}
                  </div>
                  <small>
                    {tr('sync.gitKeepsItsExistingScopeExtendedAttachments')}
                  </small>
                  <label>
                    {tr('sync.exclusions')}
                    <textarea
                      rows={3}
                      placeholder={tr('sync.oneFolderRelativePathOrZipPer')}
                      value={c.ignore}
                      onChange={(e) => change({ ignore: e.target.value })}
                    />
                  </label>
                  {remote && !dirty && (
                    <details>
                      <summary>{tr('sync.baselineMaintenance')}</summary>
                      <p>{tr('sync.separateThisDestinationSComparisonHistoryWithout')}</p>
                      <button
                        className="button"
                        disabled={s.busy}
                        onClick={() => {
                          ask('reset');
                        }}
                      >
                        {tr('sync.rebuildBaseline')}
                      </button>
                    </details>
                  )}
                  {dirty && (
                    <div className="sync-buttons">
                      <button className="button" disabled={s.busy} onClick={() => void apply()}>
                        {tr('sync.saveAndReturnToPreview')}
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
