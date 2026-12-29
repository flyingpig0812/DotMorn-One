import {displayLocale} from '../../../i18n/format.ts';
import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useRef, useState } from 'react';
import { Cloud, CloudAlert, CloudOff, FolderSync, RefreshCw } from 'lucide-react';
import { activeMode, defaults, providers, type SyncReply, type SyncRequest } from '../../../shared/sync.ts';
import './sync.css';

export type SyncPage = '同步' | '记录' | '冲突';
const initial: SyncReply = {
  config: { ...defaults },
  message: '',
  last: 0,
  saved: 'none',
  busy: false,
  retryAt: 0,
  blocked: false,
  pending: 0,
};
export function useVaultSync(
  root: string,
  dirty: () => string[],
  blocked: () => boolean,
  open: (page: SyncPage) => void,
) {
  const [state, set] = useState(initial);
  const current = useRef({ root, dirty, blocked, open });
  current.current = { root, dirty, blocked, open };
  const ref = useRef(initial),
    pending = useRef<Promise<SyncReply> | undefined>(undefined);
  const accept = (r: SyncReply) => {
    if (current.current.root === root) {
      const { comparison, folders, plan, log, ...small } = r;
      ref.current = small;
      set(small);
    }
  };
  async function request(req: SyncRequest): Promise<SyncReply> {
    if (!root || current.current.root !== root) return { ...initial, error: true, message: '请先打开笔记库。' };
    const tracked = !['history', 'status', 'guard', 'stop'].includes(req.kind);
    if (tracked && pending.current) return { ...ref.current, error: true, message: '同步正在处理。' };
    if (tracked) accept({ ...ref.current, busy: true, progress: '正在处理…' });
    const job = hostPlatform.sync
      .sync(root, { ...req, dirty: current.current.dirty() })
      .catch(() => ({ ...ref.current, busy: false, error: true, message: '同步未完成，请检查当前笔记库。' }));
    if (tracked) pending.current = job;
    const inflight = pending.current;
    const r = await job;
    if (req.kind === 'status' && inflight !== pending.current) return r;
    if (pending.current === job) pending.current = undefined;
    if (req.kind !== 'guard' && (!pending.current || r.busy)) accept(r);
    return r;
  }
  const guard = JSON.stringify(dirty().sort());
  useEffect(() => {
    if (root && activeMode(ref.current.config.provider)) void request({ kind: 'guard' });
  }, [root, guard]);
  useEffect(() => {
    pending.current = undefined;
    accept(initial);
    if (!root) return;
    let live = true,
      saveAt = 0,
      started = false,
      next = 0,
      interval = 0,
      loaded = false,
      initialAt = Date.now() + 2400;
    void request({ kind: 'status' }).then(() => {
      loaded = true;
    });
    const unlisten = hostPlatform.sync.onVaultSaved((v) => {
      if (v === root) saveAt = Date.now() + 10000;
    });
    let allowed = false,
      received = false;
    const background = hostPlatform.shell.onTrayBackground((value) => {
      received = true;
      allowed = value;
    });
    void hostPlatform.shell.trayAuto().then((value) => {
      if (!received) allowed = value;
    });
    const tick = window.setInterval(() => {
      if (!live || !loaded || !allowed) return;
      const s = ref.current,
        c = s.config,
        now = Date.now();
      if (pending.current) {
        void request({ kind: 'status' });
        return;
      }
      if (
        !c.auto ||
        !activeMode(c.provider) ||
        c.paused ||
        s.blocked ||
        current.current.blocked() ||
        now < initialAt
      )
        return;
      let trigger: SyncRequest['trigger'];
      if (interval !== c.minutes) {
        interval = c.minutes;
        next = now + interval * 60000;
      }
      if (!started) {
        started = true;
        next = now + c.minutes * 60000;
        if (c.startup) trigger = '启动';
      }
      if (s.retryAt) {
        if (now < s.retryAt) return;
        trigger = '重试';
      } else if (c.onSave && saveAt && now >= saveAt) trigger = '保存';
      else if (now >= next) trigger = '定时';
      if (trigger) {
        saveAt = 0;
        next = now + c.minutes * 60000;
        void request({ kind: 'auto', trigger });
      }
    }, 1000);
    return () => {
      live = false;
      unlisten();
      background();
      window.clearInterval(tick);
    };
  }, [root]);
  const beforeExit = useRef<() => Promise<boolean>>(async () => true);
  beforeExit.current = async () => {
    if (!root) return true;
    const running = pending.current;
    if (running) {
      if (!window.confirm(tr('sync.syncInProgressConfirmToWaitOr'))) return false;
      const result = await running;
      if (result.error || result.plan)
        return window.confirm(tr('sync.pendingSyncItemsKeepLocalFilesQuit'));
      return true;
    }
    const c = ref.current.config;
    if (!activeMode(c.provider) || !c.auto || c.paused || !c.onExit) return true;
    const result = await request({ kind: 'auto', trigger: '退出' });
    return (
      !(result.error || result.plan) || window.confirm(tr('sync.syncDidNotFinishKeepLocalFiles'))
    );
  };
  return { state, request, open, beforeExit };
}
export type VaultSync = ReturnType<typeof useVaultSync>;
export function SyncStatus({ sync }: { sync: VaultSync }) {
  const [show, toggle] = useState(false),
    box = useRef<HTMLDivElement>(null);
  const { state: s, request, open } = sync,
    c = s.config;
  useEffect(() => {
    if (!show) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) toggle(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        toggle(false);
      }
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [show]);
  if (c.provider === 'local') return null;
  const external = c.provider === 'external';
  const Icon = external
    ? FolderSync
    : c.paused
      ? CloudOff
      : s.busy
        ? RefreshCw
        : s.blocked || s.error
          ? CloudAlert
          : Cloud;
  const caption = external
    ? '由外部客户端同步'
    : c.paused
      ? '同步已暂停'
      : s.busy
        ? '同步中'
        : s.retryAt
          ? '等待重试'
          : s.blocked || s.error
            ? '同步待处理'
            : s.last
              ? tr('sync.lastSync') + ' ' + new Date(s.last).toLocaleTimeString(displayLocale())
              : '尚未同步';
  const go = (page: SyncPage) => {
    toggle(false);
    open(page);
  };
  return (
    <div className="sync-status" ref={box}>
      <button
        className="sync-toggle"
        aria-label={tr('sync.syncStatus')}
        title={uiMessage(caption)}
        aria-expanded={show}
        onClick={() => toggle(!show)}
      >
        <Icon size={14} />
        {uiMessage(caption)}
      </button>
      {show && (
        <section className="sync-actions" aria-label={tr('sync.syncActions')}>
          <strong>{uiLabel(providers[c.provider])}</strong>
          <p>
            {external
              ? tr('sync.dotmornOneMonitorsLocalChangesCheckTransfer')
              : uiMessage(s.progress) || uiMessage(s.message) || uiMessage(caption)}
          </p>
          {!external && (
            <>
              {s.busy ? (
                <button onClick={() => void request({ kind: 'stop' })}>{tr('sync.stopSync')}</button>
              ) : (
                <button
                  disabled={c.paused}
                  onClick={async () => {
                    toggle(false);
                    const r = await request({ kind: 'preview' });
                    if (r.plan || r.error) open('同步');
                  }}
                >
                  {tr('sync.syncNow')}
                </button>
              )}
              <button disabled={s.busy} onClick={() => void request({ kind: c.paused ? 'resume' : 'pause' })}>
                {c.paused ? tr('sync.resumeSync') : tr('sync.pauseSync')}
              </button>
              <button onClick={() => go('记录')}>{tr('sync.syncHistory')}</button>
              <button onClick={() => go('冲突')}>{tr('sync.viewConflicts')}</button>
            </>
          )}
          <button onClick={() => go('同步')}>{tr('sync.syncSettings')}</button>
        </section>
      )}
    </div>
  );
}
