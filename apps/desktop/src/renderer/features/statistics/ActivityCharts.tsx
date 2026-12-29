import { tr, uiLabel } from '../../../i18n/index.ts';
import {weekday, month as monthName} from '../../../i18n/format.ts';

import { useState } from 'react';
import { ChartColumn, ChartLine } from 'lucide-react';
import { buckets, period, calendar, type Report } from '../../../shared/statistics.ts';
import './statistics.css';

const short = (day: string) => day.slice(5).replace('-', '/');
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
export function Trend({ points, pick }: { points: ReturnType<typeof buckets>; pick: (day: string) => void }) {
  const [bars, toggle] = useState(false),
    [focus, hover] = useState(-1);
  const top = Math.max(4, Math.ceil(Math.max(...points.map((x) => x.count)) / 4) * 4);
  const values = points.map((p, i) => [((i + 0.5) * 1000) / points.length, 156 - (p.count / top) * 152]);
  const line = values.map((v) => v.join(',')).join(' ');
  const selected = points[focus];
  return (
    <>
      <div className="st-chart-switch">
        <button title={tr('statistics.lineChart')} aria-pressed={!bars} onClick={() => toggle(false)}>
          <ChartLine size={16} />
        </button>
        <button title={tr('statistics.barChart')} aria-pressed={bars} onClick={() => toggle(true)}>
          <ChartColumn size={16} />
        </button>
      </div>
      {!points.some((p) => p.count) ? (
        <p className="st-blank">{tr('statistics.completeTasksToSeeDailyChangesHere')}</p>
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
              aria-label={p.day + ' ' + tr('statistics.to') + ' ' + p.end + ' ' + tr('statistics.done') + ' ' + p.count + ' ' + tr('editor.items')}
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
              {selected.day !== selected.end ? ' – ' + short(selected.end) : ''} · {tr('common.items', {count: selected.count})}
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function Heatmap({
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
          <small>{tr('statistics.dailyActivity')}</small>
          <h3>{year === '12m' ? tr('statistics.past12Months') : tr('interfaceText.calendarYear', {year})}</h3>
        </div>
        <span>{tr('interfaceText.completionCount', {count: sum(counts)})}</span>
        <select
          aria-label={tr('statistics.heatmapYear')}
          value={year}
          onChange={(e) => {
            yearTo(e.target.value);
            hover('');
          }}
        >
          <option value="12m">{tr('statistics.past12Months')}</option>
          {Array.from({ length: Math.max(1, current - Number(first.slice(0, 4) || current) + 1) }, (_, i) => (
            <option key={i} value={current - i}>
              {tr('interfaceText.calendarYear', {year: current - i})}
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
          {[1, 3, 5, 0].map((d, i) => (
            <small key={d} style={{ gridColumn: 1, gridRow: 2 + i * 2 }}>
              {weekday(d, 'narrow')}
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
              (first && d >= first ? n + ' ' + uiLabel('项完成') : uiLabel('暂无记录')) +
              (breakdown[d] ? ' · ' + breakdown[d] : '');
            return d < start ? null : (
              <div key={d} style={{ display: 'contents' }}>
                {d.endsWith('-01') && col <= width && (
                  <small style={{ gridColumn: col, gridRow: 1 }}>{monthName(Number(d.slice(5, 7)) - 1)}</small>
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
        <span>{focus || tr('interfaceText.activeDays', {count: counts.filter(Boolean).length})}</span>{tr('statistics.less')}
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} data-level={i} />
        ))}
        {tr('statistics.more')}
      </div>
    </section>
  );
}
