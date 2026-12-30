import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  ChartNoAxesCombined,
  CircleCheck,
  Plus,
  X,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
} from 'lucide-react';
import type { TaskItem } from '../../../shared/contracts.ts';
import { metrics, shift, buckets, period, type Report, type Filter } from '../../../shared/statistics.ts';
import './statistics.css';

import { Trend, Heatmap } from './ActivityCharts.tsx';
const initial: Filter = { source: '', project: '', repeat: '' };
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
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
    ? [...groups.slice(0, 5), { project: uiLabel('其他'), count: sum(groups.slice(5).map((p) => p.count)) }]
    : groups;
  const year = Number(today.slice(0, 4));
  const cards = [
    {
      icon: Sparkles,
      label: '当前连续',
      n: m.streak,
      unit: '天',
      help: map.get(today)
        ? tr('interfaceText.todayDone', { count: map.get(today) ?? 0 })
        : m.streak
          ? '今天完成一项，延续连续记录'
          : '今天完成一项，开始新的记录',
    },
    {
      icon: ChartNoAxesCombined,
      label: '最佳连续',
      n: m.best,
      unit: '天',
      help: m.best ? shift(m.bestEnd, 1 - m.best) + ' ' + tr('statistics.to') + ' ' + m.bestEnd : '按每天至少完成一项计算',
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
          ? tr('interfaceText.changeNew', { count: delta })
          : tr(delta > 0 ? 'interfaceText.changeUp' : 'interfaceText.changeDown', {
              rate: Number(((Math.abs(delta) * 100) / m.previous).toFixed(1)),
            }),
    },
  ];
  return (
    <div className="st-page">
      <div className="st-row st-heading">
        <div>
          <button onClick={back} title={tr('statistics.backToTasks')}>
            {tr('statistics.tasks')}
          </button>
          　{tr('statistics.habitsTrends')}<h1>{tr('statistics.statistics')}</h1>
          <span>{tr('statistics.trackYourRhythmAndMakeSteadyProgress')}</span>
        </div>
        <button className="button primary" disabled={busy} onClick={create}>
          <Plus size={16} />
          {tr('statistics.addTask')}
        </button>
      </div>
      <div className="st-filters">
        <select
          aria-label={tr('statistics.projectFilter')}
          value={filter.project}
          onChange={(e) => set({ ...filter, project: e.target.value })}
        >
          <option value="">{tr('statistics.allProjects')}</option>
          {data?.projects.map((p) => (
            <option key={p}>{p}</option>
          ))}
          <option value="@none">{tr('statistics.unassignedProjects')}</option>
        </select>
        <select
          aria-label={tr('statistics.filterTaskSource')}
          value={filter.source}
          onChange={(e) => set({ ...filter, source: e.target.value })}
        >
          <option value="">{tr('statistics.allSources')}</option>
          <option value="inbox">{tr('statistics.manualTasks')}</option>
          <option value="note">{tr('statistics.noteTasks')}</option>
        </select>
        <select
          aria-label={tr('statistics.taskType')}
          value={filter.repeat}
          onChange={(e) => set({ ...filter, repeat: e.target.value })}
        >
          <option value="">{tr('files.allTypes')}</option>
          <option value="yes">{tr('statistics.recurringTasks')}</option>
          <option value="no">{tr('statistics.oneTimeTasks')}</option>
        </select>
        <button
          onClick={() => {
            set(initial);
            choose('30');
            more(false);
          }}
        >
          {tr('knowledge.resetFilters')}
        </button>
      </div>
      {indexing && <span>{tr('statistics.indexingTheVaultStatisticsMayBeIncomplete')}</span>}
      {failed ? (
        <div role="alert">
          {tr('statistics.statisticsUnavailable')}
          <button className="button" onClick={() => again(retry + 1)}>
            {tr('background.retry')}
          </button>
        </div>
      ) : !data ? (
        <div className="st-card st-blank" role="status">
          {tr('statistics.loadingStatistics')}
        </div>
      ) : (
        <>
          {data.warning && <span role="alert">{tr('statistics.someCompletionsNeedReviewStatisticsMayBe')}</span>}
          {!data.days.length && Object.values(filter).some(Boolean) && <span>{tr('statistics.noCompletionsMatchTheseFilters')}</span>}
          <div className="st-cards">
            {cards.map(({ icon: Icon, label, n, unit, help }) => (
              <section key={label} className="st-card st-kpi">
                <b>
                  <Icon size={19} />
                </b>
                <div>
                  {uiLabel(label)}
                  <div>
                    <strong>{n}</strong> {tr(unit === '天' ? 'native.day' : 'interfaceText.taskUnit', {count: n})}
                  </div>
                  <small>{uiMessage(help)}</small>
                </div>
              </section>
            ))}
          </div>
          <section className="st-card">
            <div className="st-row">
              <div>
                <small>{tr('statistics.weeklyComparison')}</small>
                <h3>{tr('statistics.last7DaysVsPrevious7Days')}</h3>
              </div>
              <span>
                {delta > 0 ? '+' : ''}
                {tr('common.items', {count: delta})}
              </span>
            </div>
            <div className="st-compare">
              {[m.previous, m.recent].map((n, i) => (
                <div key={i}>
                  {i ? tr('statistics.last') : tr('statistics.previous')} {tr('statistics.item7Days')}<strong>{n}</strong>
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
                <small>{tr('statistics.completionTrend')}</small>
                <h3>
                  {start} {tr('statistics.to')} {end}
                </h3>
              </div>
              <span>{tr('database.total2')} {tr('common.items', {count: total})}</span>
              <select aria-label={tr('statistics.trendPeriod')} value={range} onChange={(e) => choose(e.target.value)}>
                {['7', '30', '90'].map((d) => (
                  <option key={d} value={d}>
                    {tr('statistics.past')} {d} {tr('backup.days')}
                  </option>
                ))}
                <option value="12m">{tr('statistics.last12Months')}</option>
                {Array.from({ length: Math.max(1, year - Number(data.first.slice(0, 4) || year) + 1) }, (_, i) => (
                  <option key={i} value={year - i}>
                    {tr('interfaceText.calendarYear', {year: year - i})}
                  </option>
                ))}
                <option value="custom">{tr('statistics.customDates')}</option>
              </select>
            </div>
            {range === 'custom' && (
              <div className="st-filters">
                {custom.map((v, i) => (
                  <input
                    key={i}
                    aria-label={i ? tr('statistics.endDate') : tr('statistics.startDate')}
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
              <p>{tr('statistics.chooseAValidRangeEndingNoLater')}</p>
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
                    {tr('statistics.dailyAverage')} {(total / length).toFixed(1)} {tr('statistics.tasksDailyPeak')} {Math.max(...values)} {tr('statistics.tasksActive')}{' '}
                    {values.length} {tr('backup.days')}
                  </small>
                )}
              </>
            )}
          </section>
          <Heatmap breakdown={data.breakdown} today={today} days={map} first={data.first} pick={selectDay} />
          {!invalid && (
            <div className="st-bottom">
              <section className="st-card">
                <small>{tr('statistics.projectStatistics')} {tr('common.items', {count: total})}</small>
                <h3>{tr('statistics.projectAtCompletion')}</h3>
                {!total && <p>{tr('statistics.completeTasksToSeeTheBreakdownBy')}</p>}
                {display.map(({ project, count }, i) => (
                  <button
                    className="st-group"
                    key={i}
                    onClick={() =>
                      rest && i === 5 ? more(true) : set({ ...filter, project: project || '@none' })
                    }
                  >
                    <span>{project || tr('statistics.unassigned')}</span>
                    <span className="st-bar">
                      <i style={{ width: (100 * count) / total + '%' }} />
                    </span>
                    {count} {tr('statistics.tasks2')} {((100 * count) / total).toFixed(1)}%
                  </button>
                ))}
                {groups.length > 5 && (
                  <button onClick={() => more(!expand)}>{expand ? tr('knowledge.collapse') : tr('statistics.expandAll')}</button>
                )}
              </section>
              <section className="st-card">
                <small>{tr('statistics.completionQuality')}</small>
                <h3>{tr('statistics.onTimeRate')}　{timed ? (((early + on) / timed) * 100).toFixed(1) + '%' : '—'}</h3>
                {['提前完成', '当天完成', '逾期完成', '无截止日期', '当前逾期（实时）'].map((s, i) => (
                  <div className="st-line" key={s}>
                    {uiLabel(s)}
                    <strong>{tr('common.items', {count: [early, on, late, none, data.overdue][i]})}</strong>
                  </div>
                ))}
              </section>
            </div>
          )}
          <small>
            {tr('statistics.onlyTasksWithAnActualCompletionDate')} {data.missing ? tr('backup.another') + ' ' + data.missing + ' ' + tr('statistics.tasksMissingCompletionDates') : ''}
            {' '}{tr('statistics.completionHistoryIncludesTitlesAndSourcesIt')}
          </small>
          {day && (
            <div
              className="st-cover"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) pick('');
              }}
            >
              <aside aria-label={tr('statistics.completionDetails')}>
                <div className="st-row">
                  <h3>
                    {day} · {tr('common.items', {count: map.get(day) ?? 0})}
                  </h3>
                  <button aria-label={tr('statistics.closeDetails')} ref={close} onClick={() => pick('')}>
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
                          {t.project || tr('statistics.unassigned')}　
                          {t.at
                            ? new Date(t.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : tr('statistics.datesOnly')}
                        </small>
                        <small>{original?.path ?? tr('statistics.originalTaskRemovedOrSourceUnavailable')}</small>
                      </button>
                    );
                  })}
                {!map.get(day) && <p>{tr('statistics.noCompletionsOnThisDate')}</p>}
                <div className="st-row">
                  {skip > 0 && <button onClick={() => page(skip - 50)}>{tr('files.previousPage')}</button>}
                  {skip + 50 < (map.get(day) ?? 0) && <button onClick={() => page(skip + 50)}>{tr('files.nextPage')}</button>}
                </div>
                <div className="st-row">
                  <button onClick={() => selectDay(shift(day, -1))}>
                    <ChevronLeft size={15} />
                    {tr('statistics.previousDay')}
                  </button>
                  <button disabled={day >= today} onClick={() => selectDay(shift(day, 1))}>
                    {tr('statistics.nextDay')}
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
