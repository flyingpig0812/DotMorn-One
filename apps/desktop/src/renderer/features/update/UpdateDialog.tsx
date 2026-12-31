import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { formatBytes, localDateTime } from '../../../shared/format.ts';
import { boot } from '../../../platform/boot.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownToLine, Check, ChevronDown, X } from 'lucide-react';
import { repo, type Command, type Preferences, type Status } from '../../../shared/update.ts';
import './update.css';
const ReactMarkdown = lazy(() => import('react-markdown'));

let snapshot: Status | undefined;
const listeners = new Set<() => void>();
const publish = (state: Status) => {
  snapshot = state;
  document.documentElement.classList.toggle(
    'dt-update-dot',
    ['ready', 'deferred', 'available'].includes(state.stage) &&
      state.ignored !== state.release?.version &&
      state.remind <= Date.now(),
  );
  listeners.forEach((fn) => fn());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
function useUpdate() {
  return useSyncExternalStore(subscribe, () => snapshot);
}
async function action(cmd: Command, prefs?: Partial<Preferences>) {
  try {
    await hostPlatform.updates.updateCommand(cmd, prefs);
  } catch (e) {
    if (snapshot) publish({ ...snapshot, message: String(e).split('Error: ').at(-1) || '操作失败' });
  }
}
const size = (n: number) => formatBytes(n, 'update');
const time = (n: number) => localDateTime(n, tr('update.notCheckedYet'));
function linuxPackage(s: Status) {
  return s.kind === 'deb' || s.kind === 'appimage';
}
function Notes({ text }: { text: string }) {
  return (
    <div className="du-notes">
      <Suspense fallback={<pre>{text}</pre>}>
        <ReactMarkdown skipHtml components={{ img: () => null, a: ({ children }) => <span>{children}</span> }}>
          {text}
        </ReactMarkdown>
      </Suspense>
    </div>
  );
}
import { Choice } from '../../ui/Choice.tsx';
export function UpdateProgress({ compact = false, network }: { compact?: boolean; network?: () => void }) {
  const s = useUpdate();
  const limit = s?.limitedUntil ?? 0;
  const [, refresh] = useState(0);
  useEffect(() => {
    if (limit <= Date.now()) return;
    const id = setInterval(() => {
      if (Date.now() >= limit) {
        clearInterval(id);
        refresh((v) => v + 1);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [limit]);
  if (!s) return null;
  const limited = limit > Date.now();
  const { release: r, stage, bytes, speed, prefs: p } = s;
  const linux = linuxPackage(s);
  if (s.canUpdate === false && boot?.os === 'linux')
    return (
      <section className="dt-updates">
        <h3>{tr('update.softwareUpdate')}</h3>
        <p>
          {linux
            ? (s.kind === 'deb' ? tr('update.debInstallation') : tr('update.portableAppimage')) +
              ' ' + tr('update.noValidUpdateKeyAutomaticChecksAnd')
            : tr('update.updateThisBuildThroughItsOriginalDistribution')}
        </p>
        <button
          type="button"
          className="button"
          onClick={() => void hostPlatform.shell.openLink(repo + '/releases')}
        >
          {tr('update.viewOfficialReleases')}
        </button>
      </section>
    );
  const ready = ['ready', 'deferred'].includes(stage),
    running = ['checking', 'downloading', 'verifying', 'preparing', 'installing'].includes(stage);
  const btn = (label: string, cmd: Command) => (
    <button className="button" type="button" disabled={limited && (cmd === "check" || cmd === "download")} onClick={() => void action(cmd)}>
      {uiLabel(label)}
    </button>
  );
  const set = (patch: Partial<Preferences>) => void action('configure', patch);
  const percent = r ? Math.floor((100 * bytes) / r.asset.size) : 0;
  return (
    <section className="dt-updates">
      <h3>{tr('update.softwareUpdate')}</h3>
      <div className="du-line">
        <strong role="status">{uiMessage(s.message)}</strong>
        {stage === 'failed' && (
          <button
            type="button"
            className="button"
            onClick={() => void hostPlatform.shell.openLink(repo + '/releases')}
          >
            {tr('update.viewOfficialReleases')}
          </button>
        )}
        {stage === 'failed' && network && (
          <button className="button" onClick={network}>
            {tr('update.networkSettings')}
          </button>
        )}
        {!running && stage !== 'ready' && btn('检查更新', 'check')}
        {ready && btn(linux ? '查看更新包' : '立即安装', 'show')}
        {stage === 'checking' && btn('取消', 'cancel')}
      </div>
      {limited && <p role="status">{tr('update.resumeAt', { time: time(limit) })}</p>}
      {!compact && (
        <small>
          {tr('update.currentV')}{s.current} ·{' '}
          {uiLabel({
              setup: '安装版',
              portable: '便携版',
              zip: 'ZIP 解压版',
              deb: 'DEB 安装版',
              appimage: 'AppImage 便携版',
              dev: '开发环境',
              unknown: '未知安装类型',
            }[s.kind])}{' '}
          {tr('update.lastSuccessfulCheck')} {time(s.checked)}
          {!!s.attempted && s.attempted > s.checked && <> · {tr('update.lastAttempt')} {time(s.attempted)}</>}
        </small>
      )}
      {r && (
        <>
          <p>
            {tr('update.newVersionV')}{r.version} · {size(r.asset.size)} · {r.date.slice(0, 10)}
          </p>
          {!compact && (
            <details>
              <summary>{tr('update.whatSNew')}</summary>
              <Notes text={r.notes} />
            </details>
          )}
          {['downloading', 'paused', 'verifying'].includes(stage) && (
            <>
              <progress value={bytes} max={r.asset.size} />
              <small>
                {percent}% · {size(bytes)} / {size(r.asset.size)}{' '}
                {speed > 0 &&
                  ' · ' + size(speed) + tr('update.sAbout') + ' ' + Math.ceil((r.asset.size - bytes) / speed) + ' ' + tr('files.seconds')}
              </small>
            </>
          )}
          <div className="du-actions">
            {stage === 'downloading' && btn('暂停', 'pause')}
            {stage === 'paused' && btn('继续下载', 'download')}
            {['paused', 'downloading'].includes(stage) && btn('取消下载', 'cancel')}
            {['available', 'failed'].includes(stage) && (
              <>
                {btn(stage === 'failed' ? '重新下载' : '下载更新', 'download')}
                {btn(s.ignored === r.version ? '取消忽略' : '忽略此版本', 'ignore')}
                {btn('稍后提醒', 'later')}
              </>
            )}
          </div>
        </>
      )}
      {!compact && (
        <>
          <h3>{tr('update.updateSettings')}</h3>
          <div className="du-line">
            {tr('update.updateMethod')}
            <Choice
              title={tr('update.updateMethod')}
              value={p.mode}
              options={{ manual: '手动更新', automatic: '自动更新' }}
              change={(v) => set({ mode: v as Preferences['mode'] })}
            />
          </div>
          <small>
            {p.mode === 'manual'
              ? tr('update.contactGithubOnlyWhenYouCheckFor')
              : linux
                ? tr('update.checkDownloadAndVerifyAutomaticallyFinishInstallation')
                : tr('update.checkAndDownloadInTheBackgroundAlways')}
          </small>
          {p.mode === 'automatic' && (
            <div className="du-line">
              {tr('update.checkFrequency')}
              <Choice
                title={tr('update.checkFrequency')}
                value={p.frequency}
                options={{ launch: '每次启动', daily: '每天', weekly: '每周' }}
                change={(v) => set({ frequency: v as Preferences['frequency'] })}
              />
            </div>
          )}
          <div className="du-line">
            {tr('update.updateChannel')}
            <Choice
              title={tr('update.updateChannel')}
              disabled={running}
              value={p.channel}
              options={{ stable: '正式版', preview: '预发布版' }}
              change={(v) => set({ channel: v as Preferences['channel'] })}
            />
          </div>
          {!linux &&
            (['backup', 'restart'] as const).map((key, i) => {
              const title = i ? '更新后重新启动' : '更新前备份配置';
              return (
                <div key={key} className="du-line">
                  {uiLabel(title)}
                  <button
                    type="button"
                    role="switch"
                    aria-label={uiLabel(title)}
                    aria-checked={p[key]}
                    className="du-switch"
                    onClick={() => set({ [key]: !p[key] })}
                  >
                    <i />
                  </button>
                </div>
              );
            })}
          <details>
            <summary>{tr('update.updateHistory')}</summary>
            {!s.history.length && <p>{tr('update.noUpdateHistory')}</p>}
            {s.history.map((row, i) => (
              <p key={i}>
                v{row.from} → v{row.to} · {row.error || tr('update.updateSuccessful')} · {time(row.time)} ·{' '}
                {row.mode === 'automatic' ? tr('update.automatic2') : tr('update.manual2')}{' '}
                <small>
                  {tr('background.check')} {time(row.checked)} {tr('update.download')} {row.downloaded ? time(row.downloaded) : tr('tasks.incomplete')}
                </small>{' '}
                <button
                  className="button"
                  onClick={() =>
                    void hostPlatform.shell.openLink(repo + '/releases/tag/v' + encodeURIComponent(row.to))
                  }
                >
                  {tr('update.releaseNotes')}
                </button>
              </p>
            ))}
          </details>
          <div className="du-actions">
            {[
              ['GitHub 仓库', ''],
              ['官方下载', '/releases'],
              ['问题反馈', '/issues'],
            ].map(([label, path]) => (
              <button className="button" key={label} onClick={() => void hostPlatform.shell.openLink(repo + path)}>
                {uiLabel(label)}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
export function UpdateBar() {
  const s = useUpdate();
  if (
    !s ||
    ['idle', 'latest', 'completed'].includes(s.stage) ||
    (s.release && (s.release.version === s.ignored || s.remind > Date.now()) && s.stage === 'available')
  )
    return null;
  return (
    <button className="job-trigger" onClick={() => window.dispatchEvent(new Event('update-center'))}>
      <ArrowDownToLine size={14} />
      {s.stage === 'downloading' && s.release
        ? tr('update.downloadUpdate') + ' ' + Math.floor((s.bytes * 100) / s.release.asset.size) + '%'
        : s.stage === 'failed'
          ? tr('update.updateFailed')
          : uiMessage(s.message)}
    </button>
  );
}
export function UpdateDialog({
  busy,
  install,
  network,
}: {
  network: () => void;
  busy: boolean;
  install: () => Promise<void>;
}) {
  const s = useUpdate(),
    [center, show] = useState(false),
    [error, fail] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  const prompt = s?.stage === 'ready' && !!s.prompt,
    success = s?.stage === 'completed' && !!s.prompt;
  useEffect(() => {
    if (boot && boot.os !== 'windows' && boot.os !== 'linux') return;
    const off = hostPlatform.updates.onUpdate(publish);
    void hostPlatform.updates
      .updateCommand('status')
      .then((state) => {
        if (!snapshot || snapshot.stage === state.stage) publish(state);
      })
      .catch(() => {});
    const on = () => show(true);
    window.addEventListener('update-center', on);
    return () => {
      off();
      window.removeEventListener('update-center', on);
    };
  }, []);
  const visible = center || prompt || success;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !visible) return;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLButtonElement>('[data-safe]')?.focus();
    return () => dialog.close();
  }, [visible, prompt, success]);
  if (!s || !visible) return null;
  function dismiss() {
    if (busy && prompt) return;
    show(false);
    fail('');
    if (prompt || success) void action(success ? 'ack' : 'later');
  }
  const r = s.release,
    linux = linuxPackage(s);
  async function reveal() {
    fail('');
    try {
      await hostPlatform.updates.updateCommand('reveal');
      dismiss();
    } catch (e) {
      fail(e instanceof Error ? e.message : '无法查看更新包');
    }
  }
  return createPortal(
    <dialog
      className="du-dialog"
      aria-label={prompt ? (linux ? tr('update.viewPackage') : tr('update.installUpdate')) : tr('update.softwareUpdate')}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        disabled={busy && prompt}
        aria-label={tr('update.closeUpdateDialog')}
        className="icon-button du-close"
        onClick={dismiss}
      >
        <X size={18} />
      </button>
      {prompt && r ? (
        <>
          <h2>{tr('update.newVersionReady')}</h2>
          <p>
            DotMorn One v{s.current} → v{r.version} {tr('update.verified')}
          </p>
          <details>
            <summary>{tr('update.viewFullReleaseNotes')}</summary>
            <Notes text={r.notes} />
          </details>
          {linux ? (
            <>
              <p>{r.asset.name}</p>
              <p>
                {s.kind === 'deb'
                  ? tr('update.saveAndQuitThenOpenTheDeb')
                  : tr('update.saveAndQuitMakeTheNewAppimage')}
              </p>
            </>
          ) : (
            <p>{tr('update.installingWillCloseDotmornOne')}{s.prefs.restart ? tr('update.theAppWillRestartAutomatically') : ''}{tr('update.installNow2')}</p>
          )}
          {s.kind === 'zip' && <p>{tr('update.theUpdateWillBeExtractedIntoA')}</p>}
          {error && <p role="alert">{uiMessage(error)}</p>}
          <div className="du-actions">
            <button data-safe className="button" disabled={busy} onClick={dismiss}>
              {linux ? tr('update.remindMeLater') : tr('update.installLater')}
            </button>
            {linux ? (
              <button className="button primary" disabled={busy} onClick={() => void reveal()}>
                {tr('update.verifyAndShowInFolder')}
              </button>
            ) : (
              <button
                className="button primary"
                disabled={busy}
                onClick={() => {
                  fail('');
                  void install().catch((e) => fail(e.message));
                }}
              >
                {tr('update.installNow')}
              </button>
            )}
          </div>
        </>
      ) : success ? (
        <>
          <h2>{tr('update.updateComplete')}</h2>
          <p>{uiMessage(s.message)}</p>
          <div className="du-actions">
            <button
              className="button"
              onClick={() => void hostPlatform.shell.openLink(repo + '/releases/tag/v' + s.current)}
            >
              {tr('update.whatSNew')}
            </button>
            <button data-safe className="button" onClick={dismiss}>
              {tr('update.getStarted')}
            </button>
          </div>
        </>
      ) : (
        <UpdateProgress
          compact
          network={() => {
            dismiss();
            network();
          }}
        />
      )}
    </dialog>,
    document.body,
  );
}
