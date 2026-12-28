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
  if (j.state !== '进行中') return j.phase + ' · ' + j.state;
  if (j.phase === '扫描目录') return '扫描目录 · 已发现 ' + j.found + ' 个文件';
  return j.phase + ' ' + j.done + (j.phase === '建立索引' ? ' / ' + j.total : ' 个文件');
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
        已排除 {j.excluded} 个目录 · 复用 {j.reused} 篇
      </small>
      <small>
        {j.found} 个文件 · {j.folders} 个目录 · {j.total} 篇笔记 · {seconds.toFixed(1)} 秒
      </small>
      {active && speed > 0 && j.done < j.total && (
        <small>
          平均 {speed} 篇/秒 · 预计剩余 {Math.ceil((j.total - j.done) / speed)} 秒
        </small>
      )}
      {j.current && <small title={j.current}>{j.current}</small>}
      {!!j.failures && (
        <details>
          <summary>未处理 {j.failures} 项（最多显示 100 项）</summary>
          {j.errors.map((e, i) => (
            <p key={i}>{e}</p>
          ))}
          <button className="button" onClick={() => void hostPlatform.shell.copyCode(j.errors.join('\n'))}>
            复制详情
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
            {a}
            {a === '检查' || a === '重建' ? '索引' : ''}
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
    '已排除 ' + j.excluded + ' 个目录 · ' + Math.floor(j.elapsed / 1000) + ' 秒',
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
          aria-label="停止当前后台任务"
          title="停止当前后台任务"
          onClick={() => void act('取消')}
        >
          <X size={13} />
        </button>
      )}
      {j.state === '已取消' && (
        <button className="button" onClick={() => void act('重试')}>
          重新扫描
        </button>
      )}
      {open &&
        createPortal(
          <div ref={panel} className="job-pop" role="region" aria-label="后台任务">
            <header>
              <strong>后台任务</strong>
              <button className="icon-button" aria-label="收起后台任务" onClick={() => show(false)}>
                <X size={16} />
              </button>
            </header>
            <Details job={j} act={act} />
            <UpdateProgress compact />
            {error}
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
  if (!job) return <p>{error || '请先打开笔记库'}</p>;
  if (!loaded) return <p>{notice || '读取中…'}</p>;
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
          {job.storage} · {(job.bytes / 1048576).toFixed(2)} MB
        </span>
        <Details job={job} act={act} />
      </div>
      <label>
        性能模式
        <select value={p.mode} onChange={(e) => update({ mode: e.target.value as Mode })}>
          {['节能', '均衡', '高性能'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      <label>
        持久化索引
        <input type="checkbox" checked={p.persistent} onChange={(e) => update({ persistent: e.target.checked })} />
      </label>
      <label>
        自动更新索引
        <input type="checkbox" checked={p.automatic} onChange={(e) => update({ automatic: e.target.checked })} />
      </label>
      <label>
        显示后台任务进度
        <input
          type="checkbox"
          checked={model.visible}
          onChange={(e) => change({ ...model, visible: e.target.checked })}
        />
      </label>
      <details>
        <summary>扫描范围 · 管理排除规则</summary>
        <p>
          隐藏目录、版本控制目录和应用数据目录始终排除。规则只影响浏览与检索，原始文件、同步和备份策略保持不变。
        </p>
        <label>
          忽略 node_modules、__pycache__
          <input
            type="checkbox"
            checked={p.dependencies}
            onChange={(e) => update({ dependencies: e.target.checked })}
          />
        </label>
        <label>
          忽略编译及构建目录
          <input type="checkbox" checked={p.build} onChange={(e) => update({ build: e.target.checked })} />
        </label>
        <small>bin、obj、dist、build、release、target、vendor、packages、coverage、logs、temp</small>
        {p.custom.map((r) => (
          <div className="rule-line" key={r}>
            <code>{r}</code>
            <button
              className="icon-button"
              aria-label={'移除 ' + r}
              onClick={() => update({ custom: p.custom.filter((x) => x !== r) })}
            >
              <X size={14} />
            </button>
          </div>
        ))}
        <div className="rule-line">
          <input
            className="field"
            placeholder="例如 Projects/**/dist"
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
            添加规则
          </button>
        </div>
        <button className="button" onClick={() => update({ custom: [], dependencies: true, build: false })}>
          恢复默认规则
        </button>
      </details>
      <details>
        <summary>高级信息</summary>
        {orphans.length > 0 && (
          <div>
            不在最近列表中的索引（仅展示编号和占用）
            {orphans.map((x) => (
              <p key={x.id}>
                {x.id} · {(x.bytes / 1048576).toFixed(2)} MB
              </p>
            ))}
          </div>
        )}
        <p>索引位置（包含正文副本）</p>
        <code>{cache}</code>
        <p>
          复用 {job.reused} 篇 · 已排除 {job.excluded} 个目录
        </p>
        <div className="rule-line">
          <button
            className="button"
            onClick={() =>
              void hostPlatform.workspace.libraryFolder(job.id, true).catch(() => say('索引目录不可用'))
            }
          >
            打开索引目录
          </button>
          <button
            className="button"
            onClick={() =>
              void hostPlatform.shell.copyCode(
                [job.storage, job.state, job.phase, job.done, job.total, job.failures].join(' · '),
              )
            }
          >
            复制诊断信息
          </button>
        </div>
      </details>
      {confirm ? (
        <div className="index-card">
          仅清理「{name}」的本地索引，原始笔记、附件和备份均保留。本次切换为内存检索。
          <div className="job-actions">
            <button className="button" onClick={() => ask(false)}>
              取消清理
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
              确认清理
            </button>
          </div>
        </div>
      ) : (
        <button className="button" onClick={() => ask(true)}>
          清理索引缓存
        </button>
      )}
      <p role="status">{notice || error}</p>
    </section>
  );
}
