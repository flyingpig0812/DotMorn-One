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
const time = (n: number) => localDateTime(n, '尚未检查');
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
  if (!s) return null;
  const { release: r, stage, bytes, speed, prefs: p } = s;
  const linux = linuxPackage(s);
  if (s.canUpdate === false && boot?.os === 'linux')
    return (
      <section className="dt-updates">
        <h3>软件更新</h3>
        <p>
          {linux
            ? (s.kind === 'deb' ? 'DEB 安装版' : 'AppImage 便携版') +
              ' · 当前构建未配置可用的更新公钥，自动检查和下载已关闭。'
            : '此构建请通过原分发渠道更新。'}
        </p>
        <button
          type="button"
          className="button"
          onClick={() => void hostPlatform.shell.openLink(repo + '/releases')}
        >
          查看官方发布页
        </button>
      </section>
    );
  const ready = ['ready', 'deferred'].includes(stage),
    running = ['checking', 'downloading', 'verifying', 'preparing', 'installing'].includes(stage);
  const btn = (label: string, cmd: Command) => (
    <button className="button" type="button" onClick={() => void action(cmd)}>
      {label}
    </button>
  );
  const set = (patch: Partial<Preferences>) => void action('configure', patch);
  const percent = r ? Math.floor((100 * bytes) / r.asset.size) : 0;
  return (
    <section className="dt-updates">
      <h3>软件更新</h3>
      <div className="du-line">
        <strong role="status">{s.message}</strong>
        {stage === 'failed' && (
          <button
            type="button"
            className="button"
            onClick={() => void hostPlatform.shell.openLink(repo + '/releases')}
          >
            查看官方发布页
          </button>
        )}
        {stage === 'failed' && network && (
          <button className="button" onClick={network}>
            网络设置
          </button>
        )}
        {!running && stage !== 'ready' && btn('检查更新', 'check')}
        {ready && btn(linux ? '查看更新包' : '立即安装', 'show')}
        {stage === 'checking' && btn('取消', 'cancel')}
      </div>
      {!compact && (
        <small>
          当前 v{s.current} ·{' '}
          {
            {
              setup: '安装版',
              portable: '便携版',
              zip: 'ZIP 解压版',
              deb: 'DEB 安装版',
              appimage: 'AppImage 便携版',
              dev: '开发环境',
              unknown: '未知安装类型',
            }[s.kind]
          }{' '}
          · 上次检查 {time(s.checked)}
        </small>
      )}
      {r && (
        <>
          <p>
            新版本 v{r.version} · {size(r.asset.size)} · {r.date.slice(0, 10)}
          </p>
          {!compact && (
            <details>
              <summary>查看更新内容</summary>
              <Notes text={r.notes} />
            </details>
          )}
          {['downloading', 'paused', 'verifying'].includes(stage) && (
            <>
              <progress value={bytes} max={r.asset.size} />
              <small>
                {percent}% · {size(bytes)} / {size(r.asset.size)}{' '}
                {speed > 0 &&
                  ' · ' + size(speed) + '/s · 剩余约 ' + Math.ceil((r.asset.size - bytes) / speed) + ' 秒'}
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
          <h3>更新设置</h3>
          <div className="du-line">
            更新方式
            <Choice
              title="更新方式"
              value={p.mode}
              options={{ manual: '手动更新', automatic: '自动更新' }}
              change={(v) => set({ mode: v as Preferences['mode'] })}
            />
          </div>
          <small>
            {p.mode === 'manual'
              ? '仅在你点击检查更新时访问 GitHub。'
              : linux
                ? '自动检查并下载校验，安装由你在系统中完成。'
                : '自动检查并在后台下载，安装前始终需要你确认。'}
          </small>
          {p.mode === 'automatic' && (
            <div className="du-line">
              检查频率
              <Choice
                title="检查频率"
                value={p.frequency}
                options={{ launch: '每次启动', daily: '每天', weekly: '每周' }}
                change={(v) => set({ frequency: v as Preferences['frequency'] })}
              />
            </div>
          )}
          <div className="du-line">
            更新通道
            <Choice
              title="更新通道"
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
                  {title}
                  <button
                    type="button"
                    role="switch"
                    aria-label={title}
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
            <summary>更新历史</summary>
            {!s.history.length && <p>暂无更新记录</p>}
            {s.history.map((row, i) => (
              <p key={i}>
                v{row.from} → v{row.to} · {row.error || '更新成功'} · {time(row.time)} ·{' '}
                {row.mode === 'automatic' ? '自动' : '手动'}{' '}
                <small>
                  检查 {time(row.checked)} · 下载 {row.downloaded ? time(row.downloaded) : '未完成'}
                </small>{' '}
                <button
                  className="button"
                  onClick={() =>
                    void hostPlatform.shell.openLink(repo + '/releases/tag/v' + encodeURIComponent(row.to))
                  }
                >
                  版本说明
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
                {label}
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
        ? '下载更新 ' + Math.floor((s.bytes * 100) / s.release.asset.size) + '%'
        : s.stage === 'failed'
          ? '更新失败'
          : s.message}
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
      aria-label={prompt ? (linux ? '查看更新包' : '安装更新') : '软件更新'}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        disabled={busy && prompt}
        aria-label="关闭更新窗口"
        className="icon-button du-close"
        onClick={dismiss}
      >
        <X size={18} />
      </button>
      {prompt && r ? (
        <>
          <h2>新版本已准备就绪</h2>
          <p>
            DotMorn One v{s.current} → v{r.version} · 已通过校验
          </p>
          <details>
            <summary>查看完整更新内容</summary>
            <Notes text={r.notes} />
          </details>
          {linux ? (
            <>
              <p>{r.asset.name}</p>
              <p>
                {s.kind === 'deb'
                  ? '保存并退出后，用系统软件安装器打开 DEB 文件。'
                  : '保存并退出后，给新版 AppImage 添加可执行权限，再启动新版。原文件会保留。'}
              </p>
            </>
          ) : (
            <p>安装需要关闭 DotMorn One。{s.prefs.restart ? '完成后将自动重新启动。' : ''}是否立即安装？</p>
          )}
          {s.kind === 'zip' && <p>新版将解压到相邻的新目录，原目录保留。</p>}
          {error && <p role="alert">{error}</p>}
          <div className="du-actions">
            <button data-safe className="button" disabled={busy} onClick={dismiss}>
              {linux ? '稍后提醒' : '稍后安装'}
            </button>
            {linux ? (
              <button className="button primary" disabled={busy} onClick={() => void reveal()}>
                校验并打开所在文件夹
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
                立即安装
              </button>
            )}
          </div>
        </>
      ) : success ? (
        <>
          <h2>更新已完成</h2>
          <p>{s.message}</p>
          <div className="du-actions">
            <button
              className="button"
              onClick={() => void hostPlatform.shell.openLink(repo + '/releases/tag/v' + s.current)}
            >
              查看更新内容
            </button>
            <button data-safe className="button" onClick={dismiss}>
              开始使用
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
