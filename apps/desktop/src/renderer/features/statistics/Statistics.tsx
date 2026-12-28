import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  ChartNoAxesCombined,
  CircleCheck,
  Plus,
  X,
  ChartColumn,
  ChartLine,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
} from 'lucide-react';
import type { TaskItem } from '../../../shared/contracts.ts';
import {
  metrics,
  shift,
  buckets,
  period,
  calendar,
  type Report,
  type Filter,
} from '../../../shared/statistics.ts';
import './statistics.css';

const initial: Filter = { source: '', project: '', repeat: '' };
const short = (day: string) => day.slice(5).replace('-', '/');
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
function Trend({ points, pick }: { points: ReturnType<typeof buckets>; pick: (day: string) => void }) {
  const [bars, toggle] = useState(false),
    [focus, hover] = useState(-1);
  const top = Math.max(4, Math.ceil(Math.max(...points.map((x) => x.count)) / 4) * 4);
  const values = points.map((p, i) => [((i + 0.5) * 1000) / points.length, 156 - (p.count / top) * 152]);
  const line = values.map((v) => v.join(',')).join(' ');
  const selected = points[focus];
  return (
    <>
      <div className="st-chart-switch">
        <button title="折线图" aria-pressed={!bars} onClick={() => toggle(false)}>
          <ChartLine size={16} />
        </button>
        <button title="柱状图" aria-pressed={bars} onClick={() => toggle(true)}>
          <ChartColumn size={16} />
        </button>
      </div>
      {!points.some((p) => p.count) ? (
        <p className="st-blank">开始完成任务后，这里会显示每日变化。</p>
      ) : (
        <div className="st-plot" onMouseLeave={() => hover(-1)}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} style={{ top: (4 + i * 38) / 1.6 + '%' }} className="st-grid">
              <span>{top - (i * top) / 4}</span>
            </div>
          ))}
          <svg viewBox="0 0 1000 160" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="statShade" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".24" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
              </linearGradient>
            </defs>
            {bars ? (
              values.map(([x, y], i) => (
                <rect
                  key={i}
                  x={x - 290 / points.length}
                  y={y}
                  width={580 / points.length}
                  height={156 - y}
                  rx="3"
                  fill="currentColor"
                />
              ))
            ) : (
              <>
                <polygon
                  points={values[0][0] + ',156 ' + line + ' ' + values.at(-1)![0] + ',156'}
                  fill="url(#statShade)"
                />
                <polyline
                  points={line}
                  fill="none"
                  stroke="currentColor"
                  vectorEffect="non-scaling-stroke"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
              </>
            )}
          </svg>
          {points.map((p, i) => (
            <button
              key={p.day}
              style={{ left: (i * 100) / points.length + '%', width: 100 / points.length + '%' }}
              aria-label={p.day + ' 至 ' + p.end + ' 完成 ' + p.count + ' 项'}
              onMouseEnter={() => hover(i)}
              onFocus={() => hover(i)}
              onBlur={() => hover(-1)}
              onClick={() => pick(p.day)}
            >
              {i % Math.ceil(points.length / 5) === 0 && <small>{short(p.day)}</small>}
            </button>
          ))}
          {selected && (
            <div className="st-tip" style={{ left: 'clamp(78px,' + values[focus][0] / 10 + '%,100% - 78px)' }}>
              {short(selected.day)}
              {selected.day !== selected.end ? ' – ' + short(selected.end) : ''} · {selected.count} 项
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Heatmap({
  today,
  days,
  first,
  pick,
  breakdown,
}: {
  breakdown: Report['breakdown'];
  today: string;
  days: Map<string, number>;
  first: string;
  pick: (d: string) => void;
}) {
  const [year, yearTo] = useState('12m');
  const [start, end] = period(today, year);
  const dates = calendar(start, end);
  const [focus, hover] = useState('');
  const current = Number(today.slice(0, 4));
  const width = Math.ceil(dates.length / 7);
  const counts = dates.map((d) => (d >= start ? (days.get(d) ?? 0) : 0));
  return (
    <section className="st-card">
      <div className="st-row">
        <div>
          <small>每日节奏</small>
          <h3>{year === '12m' ? '过去 12 个月' : year + ' 年'}</h3>
        </div>
        <span>{sum(counts)} 条完成记录</span>
        <select
          aria-label="热力图年份"
          value={year}
          onChange={(e) => {
            yearTo(e.target.value);
            hover('');
          }}
        >
          <option value="12m">过去 12 个月</option>
          {Array.from({ length: Math.max(1, current - Number(first.slice(0, 4) || current) + 1) }, (_, i) => (
            <option key={i} value={current - i}>
              {current - i} 年
            </option>
          ))}
        </select>
      </div>
      <div className="st-heat-scroll">
        <div
          className="st-heat"
          style={{ gridTemplateColumns: '22px repeat(' + width + ',1fr)' }}
          onMouseLeave={() => hover('')}
        >
          {['一', '三', '五', '日'].map((d, i) => (
            <small key={d} style={{ gridColumn: 1, gridRow: 2 + i * 2 }}>
              {d}
            </small>
          ))}
          {dates.map((d, i) => {
            const col = Math.floor(i / 7) + 2,
              row = (i % 7) + 2,
              n = counts[i];
            const level = n >= 10 ? 4 : n >= 6 ? 3 : n >= 3 ? 2 : n ? 1 : 0;
            const label =
              d +
              ' · ' +
              (first && d >= first ? n + ' 项完成' : '暂无记录') +
              (breakdown[d] ? ' · ' + breakdown[d] : '');
            return d < start ? null : (
              <div key={d} style={{ display: 'contents' }}>
                {d.endsWith('-01') && col <= width && (
                  <small style={{ gridColumn: col, gridRow: 1 }}>{Number(d.slice(5, 7))}月</small>
                )}
                <button
                  style={{ gridColumn: col, gridRow: row }}
                  className={!first || d < first ? 'st-untracked' : ''}
                  aria-label={label}
                  title={label}
                  data-level={level}
                  onFocus={() => hover(label)}
                  onBlur={() => hover('')}
                  onMouseEnter={() => hover(label)}
                  onClick={() => pick(d)}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className="st-legend">
        <span>{focus || '活跃 ' + counts.filter(Boolean).length + ' 天'}</span>少
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} data-level={i} />
        ))}
        多
      </div>
    </section>
  );
}
type Props = {
  root: string;
  today: string;
  tasks: TaskItem[] | null;
  busy: boolean;
  indexing: boolean;
  create: () => void;
  open: (task: TaskItem) => void;
  back: () => void;
};
export default function Statistics({ root, today, tasks, busy, indexing, create, open, back }: Props) {
  const [filter, set] = useState(initial),
    [range, choose] = useState('30'),
    [expand, more] = useState(false);
  const [custom, edit] = useState(() => period(today, '30'));
  const [start, end] = range === 'custom' ? custom : period(today, range);
  const [day, pick] = useState(''),
    [skip, page] = useState(0);
  const [data, show] = useState<Report>(),
    [failed, error] = useState(false),
    [retry, again] = useState(0);
  const close = useRef<HTMLButtonElement>(null);
  function selectDay(d: string) {
    page(0);
    pick(d);
  }
  const invalid = !start || !end || start > end || end > today || start < '1900-01-01';
  useEffect(() => {
    if (!tasks || invalid) return;
    let stale = false;
    error(false);
    const timer = setTimeout(
      () =>
        void hostPlatform.statistics
          .statistics(root, { ...filter, start, end, today, day, skip })
          .then((d) => {
            if (!stale) show(d);
          })
          .catch(() => {
            if (!stale) error(true);
          }),
      65,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [root, filter, start, end, today, day, skip, tasks, retry, invalid]);
  useEffect(() => {
    if (!day) return;
    close.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        pick('');
      }
    };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, [day]);
  const map = useMemo(() => new Map(data?.days.map((p) => [p.day, p.count])), [data]);
  const m = metrics(data?.days ?? [], today);
  const delta = m.recent - m.previous;
  const points = useMemo(
    () => (invalid ? [] : buckets(data?.days ?? [], start, end, range === '12m' || range.length === 4)),
    [data, start, end, invalid, range],
  );
  const values = data?.days.filter((p) => p.day >= start && p.day <= end).map((p) => p.count) ?? [];
  const total = sum(values),
    length = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  const [early, on, late, none] = data?.quality ?? [0, 0, 0, 0],
    timed = early + on + late;
  const groups = data?.groups ?? [],
    rest = !expand && groups.length > 5;
  const display = rest
    ? [...groups.slice(0, 5), { project: '其他', count: sum(groups.slice(5).map((p) => p.count)) }]
    : groups;
  const year = Number(today.slice(0, 4));
  const cards = [
    {
      icon: Sparkles,
      label: '当前连续',
      n: m.streak,
      unit: '天',
      help: map.get(today)
        ? '今天已完成 ' + map.get(today) + ' 项'
        : m.streak
          ? '今天完成一项，延续连续记录'
          : '今天完成一项，开始新的记录',
    },
    {
      icon: ChartNoAxesCombined,
      label: '最佳连续',
      n: m.best,
      unit: '天',
      help: m.best ? shift(m.bestEnd, 1 - m.best) + ' 至 ' + m.bestEnd : '按每天至少完成一项计算',
    },
    {
      icon: CircleCheck,
      label: '近 7 天完成',
      n: m.recent,
      unit: '项',
      help: !delta
        ? m.recent
          ? '与前 7 天持平'
          : '暂无完成记录'
        : !m.previous
          ? '新增 ' + delta + ' 项'
          : '较前 7 天' +
            (delta > 0 ? '增长 ' : '下降 ') +
            Number(((Math.abs(delta) * 100) / m.previous).toFixed(1)) +
            '%',
    },
  ];
  return (
    <div className="st-page">
      <div className="st-row st-heading">
        <div>
          <button onClick={back} title="返回任务清单">
            ‹ 任务清单
          </button>
          　习惯与趋势<h1>统计</h1>
          <span>记录自己的节奏，持续一点点进步。</span>
        </div>
        <button className="button primary" disabled={busy} onClick={create}>
          <Plus size={16} />
          新增任务
        </button>
      </div>
      <div className="st-filters">
        <select
          aria-label="统计项目"
          value={filter.project}
          onChange={(e) => set({ ...filter, project: e.target.value })}
        >
          <option value="">全部项目</option>
          {data?.projects.map((p) => (
            <option key={p}>{p}</option>
          ))}
          <option value="@none">未分配项目</option>
        </select>
        <select
          aria-label="任务来源筛选"
          value={filter.source}
          onChange={(e) => set({ ...filter, source: e.target.value })}
        >
          <option value="">全部来源</option>
          <option value="inbox">手动任务</option>
          <option value="note">笔记任务</option>
        </select>
        <select
          aria-label="任务类型"
          value={filter.repeat}
          onChange={(e) => set({ ...filter, repeat: e.target.value })}
        >
          <option value="">全部类型</option>
          <option value="yes">重复任务</option>
          <option value="no">普通任务</option>
        </select>
        <button
          onClick={() => {
            set(initial);
            choose('30');
            more(false);
          }}
        >
          重置筛选
        </button>
      </div>
      {indexing && <span>笔记库索引中，统计可能暂不完整。</span>}
      {failed ? (
        <div role="alert">
          统计暂不可用。
          <button className="button" onClick={() => again(retry + 1)}>
            重试
          </button>
        </div>
      ) : !data ? (
        <div className="st-card st-blank" role="status">
          正在加载统计数据…
        </div>
      ) : (
        <>
          {data.warning && <span role="alert">有完成记录尚未核对，统计可能不完整。</span>}
          {!data.days.length && Object.values(filter).some(Boolean) && <span>当前筛选条件下暂无完成记录。</span>}
          <div className="st-cards">
            {cards.map(({ icon: Icon, label, n, unit, help }) => (
              <section key={label} className="st-card st-kpi">
                <b>
                  <Icon size={19} />
                </b>
                <div>
                  {label}
                  <div>
                    <strong>{n}</strong> {unit}
                  </div>
                  <small>{help}</small>
                </div>
              </section>
            ))}
          </div>
          <section className="st-card">
            <div className="st-row">
              <div>
                <small>周度对比</small>
                <h3>最近 7 天 vs 前 7 天</h3>
              </div>
              <span>
                {delta > 0 ? '+' : ''}
                {delta} 项
              </span>
            </div>
            <div className="st-compare">
              {[m.previous, m.recent].map((n, i) => (
                <div key={i}>
                  {i ? '最近' : '前'} 7 天<strong>{n}</strong>
                  <div className="st-bar">
                    <i style={{ width: (n * 100) / Math.max(1, m.previous, m.recent) + '%' }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section className="st-card">
            <div className="st-row">
              <div>
                <small>完成趋势</small>
                <h3>
                  {start} 至 {end}
                </h3>
              </div>
              <span>共 {total} 项</span>
              <select aria-label="趋势周期" value={range} onChange={(e) => choose(e.target.value)}>
                {['7', '30', '90'].map((d) => (
                  <option key={d} value={d}>
                    过去 {d} 天
                  </option>
                ))}
                <option value="12m">近 12 个月</option>
                {Array.from({ length: Math.max(1, year - Number(data.first.slice(0, 4) || year) + 1) }, (_, i) => (
                  <option key={i} value={year - i}>
                    {year - i} 年
                  </option>
                ))}
                <option value="custom">自定义日期</option>
              </select>
            </div>
            {range === 'custom' && (
              <div className="st-filters">
                {custom.map((v, i) => (
                  <input
                    key={i}
                    aria-label={i ? '结束日期' : '开始日期'}
                    type="date"
                    min="1900-01-01"
                    max={today}
                    value={v}
                    onChange={(e) => edit(custom.map((s, j) => (i === j ? e.target.value : s)))}
                  />
                ))}
              </div>
            )}
            {invalid ? (
              <p>请选择有效的日期范围，结束日期不能晚于今天。</p>
            ) : (
              <>
                <Trend
                  points={points}
                  pick={(d) =>
                    selectDay(
                      data.days.find((p) => p.day >= d && p.day <= (points.find((x) => x.day === d)?.end ?? d))
                        ?.day ?? d,
                    )
                  }
                />
                {!!total && (
                  <small>
                    日均 {(total / length).toFixed(1)} 项　 ·　 单日最高 {Math.max(...values)} 项　 ·　 活跃{' '}
                    {values.length} 天
                  </small>
                )}
              </>
            )}
          </section>
          <Heatmap breakdown={data.breakdown} today={today} days={map} first={data.first} pick={selectDay} />
          {!invalid && (
            <div className="st-bottom">
              <section className="st-card">
                <small>项目统计 · {total} 项</small>
                <h3>按完成时的项目</h3>
                {!total && <p>完成任务后，这里会显示项目分布。</p>}
                {display.map(({ project, count }, i) => (
                  <button
                    className="st-group"
                    key={i}
                    onClick={() =>
                      rest && i === 5 ? more(true) : set({ ...filter, project: project || '@none' })
                    }
                  >
                    <span>{project || '未分配'}</span>
                    <span className="st-bar">
                      <i style={{ width: (100 * count) / total + '%' }} />
                    </span>
                    {count} 项 · {((100 * count) / total).toFixed(1)}%
                  </button>
                ))}
                {groups.length > 5 && (
                  <button onClick={() => more(!expand)}>{expand ? '收起' : '展开全部'}</button>
                )}
              </section>
              <section className="st-card">
                <small>完成质量</small>
                <h3>按时完成率　{timed ? (((early + on) / timed) * 100).toFixed(1) + '%' : '—'}</h3>
                {['提前完成', '当天完成', '逾期完成', '无截止日期', '当前逾期（实时）'].map((s, i) => (
                  <div className="st-line" key={s}>
                    {s}
                    <strong>{[early, on, late, none, data.overdue][i]} 项</strong>
                  </div>
                ))}
              </section>
            </div>
          )}
          <small>
            仅统计有实际完成时间的任务。{data.missing ? '另有 ' + data.missing + ' 项缺少完成日期。' : ''}
            完成记录含标题与来源，保存在本机，清理任务和索引后仍保留。
          </small>
          {day && (
            <div
              className="st-cover"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) pick('');
              }}
            >
              <aside aria-label="完成明细">
                <div className="st-row">
                  <h3>
                    {day} · {map.get(day) ?? 0} 项
                  </h3>
                  <button aria-label="关闭明细" ref={close} onClick={() => pick('')}>
                    <X size={18} />
                  </button>
                </div>
                {data.entries
                  .filter((t) => t.day === day)
                  .map((t) => {
                    const original = tasks?.find(
                      (a) => a.path === t.path && a.offset === t.offset && a.text === t.current && a.completed,
                    );
                    return (
                      <button
                        key={t.id}
                        className="st-entry"
                        disabled={!original}
                        onClick={() => {
                          if (original) {
                            pick('');
                            open(original);
                          }
                        }}
                      >
                        <strong>
                          {t.title} {original && <ArrowUpRight size={14} />}
                        </strong>
                        <small>
                          {t.project || '未分配'}　
                          {t.at
                            ? new Date(t.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : '仅日期'}
                        </small>
                        <small>{original?.path ?? '原任务已清理或来源不可用'}</small>
                      </button>
                    );
                  })}
                {!map.get(day) && <p>当日没有完成记录。</p>}
                <div className="st-row">
                  {skip > 0 && <button onClick={() => page(skip - 50)}>上一页</button>}
                  {skip + 50 < (map.get(day) ?? 0) && <button onClick={() => page(skip + 50)}>下一页</button>}
                </div>
                <div className="st-row">
                  <button onClick={() => selectDay(shift(day, -1))}>
                    <ChevronLeft size={15} />
                    前一天
                  </button>
                  <button disabled={day >= today} onClick={() => selectDay(shift(day, 1))}>
                    后一天
                    <ChevronRight size={15} />
                  </button>
                </div>
              </aside>
            </div>
          )}
        </>
      )}
    </div>
  );
}
