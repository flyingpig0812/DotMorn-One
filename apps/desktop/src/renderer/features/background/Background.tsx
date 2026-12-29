import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { UpdateProgress } from '../update/UpdateDialog.tsx';
import { preferences, type Preferences } from '../../../shared/scan-rules.ts';
import { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Activity, CheckCircle, AlertTriangle, X } from 'lucide-react';
import { useLocal } from '../../lib/local.ts';
import type { Action, Progress, Mode } from '../../../shared/background.ts';
import './background.css';

function useJob(id: string) {
  const [job, set] = useState<Progress>();
  const [cache, path] = useState('');
  const [error, fail] = useState('');
  const act = async (action?: Action) => {
    try {
      const result = await hostPlatform.library.background(id || job?.id || '', Number.MAX_SAFE_INTEGER, action);
      if (result) {
        set(result.job);
        path(result.cache);
        fail('');
      }
    } catch {
      fail('无法获取后台任务，请稍后重试');
    }
  };
  useEffect(() => {
    void act();
    const receive = (e: Event) => {
      const j = (e as CustomEvent<Progress>).detail;
      if (!id || j.id === id) set(j);
    };
    window.addEventListener('library-progress', receive);
    return () => window.removeEventListener('library-progress', receive);
  }, [id]);
  return { job, act, cache, error };
}
function summary(j: Progress) {
  const phase = uiLabel(j.phase);
  if (j.state !== '进行中') return phase + ' · ' + uiLabel(j.state);
  if (j.phase === '扫描目录') return tr('interfaceText.scanning', { count: j.found });
  if (j.phase === '建立索引') return phase + ' ' + j.done + ' / ' + j.total;
  return tr('interfaceText.files', { phase, count: j.done });
}
function Details({ job: j, act }: { job: Progress; act: (a: Action) => void }) {
  const seconds = j.elapsed / 1000;
  const speed = seconds > 1 && j.phase === '建立索引' ? Math.round(j.done / seconds) : 0;
  const active = j.state === '进行中' || j.state === '已暂停';
  return (
    <div className="job-details">
      <div>
        {summary(j)}{' '}
        {j.phase === '建立索引' && j.total > 0 && active && Math.floor((j.done * 100) / j.total) + '%'}
      </div>
      {active && <progress value={j.phase === '建立索引' ? j.done : undefined} max={j.total || 1} />}
      <small title={j.root}>{j.root}</small>
      <small>
        {tr('background.excluded')} {j.excluded} {tr('background.foldersReused')} {j.reused} {tr('background.notes')}
      </small>
      <small>
        {tr('interfaceText.fileCount', { count: j.found })} · {tr('interfaceText.folderCount', { count: j.folders })} · {tr('interfaceText.noteCount', { count: j.total })} · {seconds.toFixed(1)} {tr('files.seconds')}
      </small>
      {active && speed > 0 && j.done < j.total && (
        <small>
          {tr('background.average')} {speed} {tr('background.notesSRemaining')} {Math.ceil((j.total - j.done) / speed)} {tr('files.seconds')}
        </small>
      )}
      {j.current && <small title={j.current}>{j.current}</small>}
      {!!j.failures && (
        <details>
          <summary>{tr('background.pending')} {j.failures} {tr('background.itemsUpTo100Shown')}</summary>
          {j.errors.map((e, i) => (
            <p key={i}>{uiMessage(e)}</p>
          ))}
          <button className="button" onClick={() => void hostPlatform.shell.copyCode(j.errors.join('\n'))}>
            {tr('background.copyDetails')}
          </button>
        </details>
      )}
      <div className="job-actions">
        {(active
          ? [j.state === '已暂停' ? '继续' : '暂停', '取消']
          : j.state === '已完成'
            ? ['检查', '重建']
            : ['重试', '重建']
        ).map((a) => (
          <button key={a} className="button" onClick={() => act(a as Action)}>
            {a === '检查' ? tr('interfaceText.checkIndex') : a === '重建' ? tr('interfaceText.rebuildIndex') : uiLabel(a)}
          </button>
        ))}
      </div>
    </div>
  );
}
export function Background({ id }: { id: string }) {
  const { job: j, act, error } = useJob(id);
  const [visible] = useLocal('job-progress', true);
  const [open, show] = useState(false),
    [hidden, hide] = useState(false);
  const panel = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    hide(false);
    if (j?.state !== '已完成') return;
    if (!j.elapsed) {
      hide(true);
      return;
    }
    const timer = setTimeout(() => hide(true), 3000);
    return () => clearTimeout(timer);
  }, [j?.state, j?.started]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) show(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        show(false);
      }
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);
  if (!j || (!open && (hidden || !visible) && !j.failures)) return null;
  const Icon = j.failures ? AlertTriangle : j.state === '已完成' ? CheckCircle : Activity;
  const name = j.root.split(/[\\/]/).pop() || j.root;
  const tip = [
    j.root,
    summary(j),
    tr('interfaceText.excluded', { count: j.excluded, seconds: Math.floor(j.elapsed / 1000) }),
  ].join('\n');
  return (
    <>
      <button className="job-trigger" ref={button} aria-expanded={open} title={tip} onClick={() => show(!open)}>
        <Icon size={14} />
        <span>
          {name} · {summary(j)}
        </span>
        {j.phase === '建立索引' && j.total > 0 && j.state === '进行中' && (
          <>
            <progress max={j.total} value={j.done} />
            {Math.floor((j.done * 100) / j.total)}%
          </>
        )}
      </button>
      {(j.state === '进行中' || j.state === '已暂停') && (
        <button
          className="icon-button"
          aria-label={tr('background.stopCurrentJob')}
          title={tr('background.stopCurrentJob')}
          onClick={() => void act('取消')}
        >
          <X size={13} />
        </button>
      )}
      {j.state === '已取消' && (
        <button className="button" onClick={() => void act('重试')}>
          {tr('background.rescan')}
        </button>
      )}
      {open &&
        createPortal(
          <div ref={panel} className="job-pop" role="region" aria-label={tr('background.backgroundJobs')}>
            <header>
              <strong>{tr('background.backgroundJobs')}</strong>
              <button className="icon-button" aria-label={tr('background.collapseBackgroundJobs')} onClick={() => show(false)}>
                <X size={16} />
              </button>
            </header>
            <Details job={j} act={act} />
            <UpdateProgress compact />
            {uiMessage(error)}
          </div>,
          document.body,
        )}
    </>
  );
}
export type IndexDraft = { id: string; value: Preferences; visible: boolean };
export function IndexSettings({ draft, change }: { draft?: IndexDraft; change: (next: IndexDraft) => void }) {
  const { job, act, cache, error } = useJob('');
  const [visible] = useLocal('job-progress', true);
  const [confirm, ask] = useState(false),
    [notice, say] = useState(''),
    [rule, edit] = useState('');
  const [orphans, list] = useState<{ id: string; bytes: number }[]>([]);
  useEffect(() => {
    void hostPlatform.library
      .orphanCaches()
      .then(list)
      .catch(() => say('无法读取历史缓存清单'));
  }, [job?.id]);
  const [loaded, load] = useState<Preferences>();
  const id = job?.id;
  useEffect(() => {
    if (id)
      void hostPlatform.library
        .indexPrefs(id)
        .then(load)
        .catch(() => say('读取索引设置失败'));
  }, [id]);
  if (!job) return <p>{uiMessage(error) || tr('background.openAVaultFirst')}</p>;
  if (!loaded) return <p>{uiMessage(notice) || tr('background.reading')}</p>;
  const model = draft?.id === job.id ? draft : { id: job.id, value: loaded, visible };
  const p = model.value;
  const update = (patch: Partial<Preferences>) => change({ ...model, value: { ...p, ...patch } });
  function add() {
    try {
      update({ custom: preferences({ ...p, custom: [...p.custom, rule] }).custom });
      edit('');
      say('');
    } catch (e) {
      say((e as Error).message);
    }
  }
  const name = job.root.split(/[\\/]/).pop() || job.root;
  return (
    <section className="job-settings">
      <div className="index-card">
        <strong title={job.root}>{name}</strong>
        <span>
          {uiLabel(job.storage)} · {(job.bytes / 1048576).toFixed(2)} MB
        </span>
        <Details job={job} act={act} />
      </div>
      <label>
        {tr('background.performanceMode')}
        <select value={p.mode} onChange={(e) => update({ mode: e.target.value as Mode })}>
          {['节能', '均衡', '高性能'].map((m) => (
            <option key={m} value={m}>{uiLabel(m)}</option>
          ))}
        </select>
      </label>
      <label>
        {tr('background.persistentIndex')}
        <input type="checkbox" checked={p.persistent} onChange={(e) => update({ persistent: e.target.checked })} />
      </label>
      <label>
        {tr('background.updateIndexAutomatically')}
        <input type="checkbox" checked={p.automatic} onChange={(e) => update({ automatic: e.target.checked })} />
      </label>
      <label>
        {tr('background.showBackgroundProgress')}
        <input
          type="checkbox"
          checked={model.visible}
          onChange={(e) => change({ ...model, visible: e.target.checked })}
        />
      </label>
      <details>
        <summary>{tr('background.scanScopeExclusions')}</summary>
        <p>
          {tr('background.hiddenVersionControlAndAppDataFolders')}
        </p>
        <label>
          {tr('background.ignoreNodeModulesAndPycache')}
          <input
            type="checkbox"
            checked={p.dependencies}
            onChange={(e) => update({ dependencies: e.target.checked })}
          />
        </label>
        <label>
          {tr('background.ignoreBuildFolders')}
          <input type="checkbox" checked={p.build} onChange={(e) => update({ build: e.target.checked })} />
        </label>
        <small>bin、obj、dist、build、release、target、vendor、packages、coverage、logs、temp</small>
        {p.custom.map((r) => (
          <div className="rule-line" key={r}>
            <code>{r}</code>
            <button
              className="icon-button"
              aria-label={tr('background.remove') + ' ' + r}
              onClick={() => update({ custom: p.custom.filter((x) => x !== r) })}
            >
              <X size={14} />
            </button>
          </div>
        ))}
        <div className="rule-line">
          <input
            className="field"
            placeholder={tr('background.exampleProjectsDist')}
            value={rule}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <button className="button" disabled={!rule.trim()} onClick={add}>
            {tr('background.addRule')}
          </button>
        </div>
        <button className="button" onClick={() => update({ custom: [], dependencies: true, build: false })}>
          {tr('background.restoreDefaultRules')}
        </button>
      </details>
      <details>
        <summary>{tr('background.advancedDetails')}</summary>
        {orphans.length > 0 && (
          <div>
            {tr('background.indexesOutsideRecentIdAndSizeOnly')}
            {orphans.map((x) => (
              <p key={x.id}>
                {x.id} · {(x.bytes / 1048576).toFixed(2)} MB
              </p>
            ))}
          </div>
        )}
        <p>{tr('background.indexLocationIncludesCopiesOfNoteText')}</p>
        <code>{cache}</code>
        <p>
          {tr('background.reused')} {job.reused} {tr('background.notesExcluded')} {job.excluded} {tr('background.folders2')}
        </p>
        <div className="rule-line">
          <button
            className="button"
            onClick={() =>
              void hostPlatform.workspace.libraryFolder(job.id, true).catch(() => say('索引目录不可用'))
            }
          >
            {tr('background.openIndexFolder')}
          </button>
          <button
            className="button"
            onClick={() =>
              void hostPlatform.shell.copyCode(
                [job.storage, job.state, job.phase, job.done, job.total, job.failures].join(' · '),
              )
            }
          >
            {tr('background.copyDiagnostics')}
          </button>
        </div>
      </details>
      {confirm ? (
        <div className="index-card">
          {tr('background.clearTheLocalIndexFor')}{name}{tr('background.onlyNotesAttachmentsAndBackupsStayIntact')}
          <div className="job-actions">
            <button className="button" onClick={() => ask(false)}>
              {tr('background.cancelCleanup')}
            </button>
            <button
              className="button"
              onClick={async () => {
                ask(false);
                try {
                  await hostPlatform.library.clearIndex(job.id);
                  say('已清理索引缓存');
                } catch {
                  say('无法安全清理，请检查目录和文件占用');
                }
              }}
            >
              {tr('background.confirmCleanup')}
            </button>
          </div>
        </div>
      ) : (
        <button className="button" onClick={() => ask(true)}>
          {tr('background.clearIndexCache')}
        </button>
      )}
      <p role="status">{uiMessage(notice) || uiMessage(error)}</p>
    </section>
  );
}
