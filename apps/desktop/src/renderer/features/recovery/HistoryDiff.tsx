import { tr, uiLabel } from '../../../i18n/index.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import { compareLines, type DiffLine } from '../../../shared/line-diff.ts';
import type { Compare } from '../../../shared/history.ts';

function display(value: string) {
  return value.replace(/^\uFEFF/, '⟨BOM⟩').replace(/\r$/, '␍') || ' ';
}
function Row({ row, active }: { row: DiffLine; active: boolean }) {
  const { kind, group, oldLine, newLine, oldText, newText } = row;
  const label = { same: '相同', edit: '修改', add: '新增', remove: '删除' }[kind];
  return (
    <div className={'diff-line ' + kind + (active ? ' focused' : '')} data-hunk={group} aria-label={uiLabel(label)}>
      <div className="diff-old">
        {oldLine !== undefined && (
          <>
            <span>
              {oldLine} {group ? '−' : ' '}
            </span>
            <code>{display(oldText!)}</code>
          </>
        )}
      </div>
      <div className="diff-new">
        {newLine !== undefined && (
          <>
            <span>
              {newLine} {group ? '+' : ' '}
            </span>
            <code>{display(newText!)}</code>
          </>
        )}
      </div>
    </div>
  );
}

export function HistoryDiff({
  data,
  left = tr('editor.history'),
  right = tr('backup.currentFile'),
}: {
  data: Pick<Compare, 'after' | 'before' | 'changed'>;
  left?: string;
  right?: string;
}) {
  // 历史服务按恢复方向命名。after 是历史内容，before 是磁盘当前内容。
  const { after: history, before: current } = data;
  const rows = useMemo(() => (history === null ? null : compareLines(history, current)), [history, current]);
  const [only, filter] = useState(false),
    [active, select] = useState(1);
  const host = useRef<HTMLDivElement>(null);
  const count = rows?.reduce((max, r) => Math.max(max, r.group), 0) ?? 0;
  useEffect(() => {
    const region = host.current;
    if (!region || !count) return;
    const target = region.querySelector('[data-hunk="' + active + '"]');
    target?.scrollIntoView({ block: 'center' });
  }, [active, only, count]);
  if (history === null) return <p className="history-summary">{tr('backup.showingSummariesOnlySelectATextFile')}</p>;
  if (!rows)
    return (
      <div className="history-summary">
        {tr('backup.fileTooLargeForLineComparisonRestore')}
        <details>
          <summary>{tr('backup.viewFirst4000Characters')}</summary>
          <p>{left}</p>
          <pre>{history.slice(0, 4000)}</pre>
          <p>{right}</p>
          <pre>{current?.slice(0, 4000) ?? tr('backup.currentFileMissing')}</pre>
        </details>
      </div>
    );
  return (
    <div className="history-compare" ref={host}>
      <div className="diff-sticky">
        <div className="diff-tools">
          <label>
            <input type="checkbox" disabled={!count} checked={only} onChange={(e) => filter(e.target.checked)} />
            {tr('backup.changesOnly')}
          </label>
          <span role="status">
            {count ? active + ' / ' + count + ' ' + tr('backup.changes') : data.changed ? tr('backup.fileBytesDiffer') : tr('backup.noDifferences')}
          </span>
          <button
            className="icon-button"
            title={tr('backup.previousChange')}
            aria-label={tr('backup.previousChange')}
            disabled={!count}
            onClick={() => select(active === 1 ? count : active - 1)}
          >
            <ArrowUp size={14} />
          </button>
          <button
            className="icon-button"
            title={tr('backup.nextChange')}
            aria-label={tr('backup.nextChange')}
            disabled={!count}
            onClick={() => select(active === count ? 1 : active + 1)}
          >
            <ArrowDown size={14} />
          </button>
        </div>
        <div className="diff-head">
          <strong>{left}</strong>
          <strong>{right}</strong>
        </div>
        <div className="diff-legend">{tr('backup.deletedAddedAdjacentAndIndicateAnEdit')}</div>
      </div>
      {current === null && <p>{tr('backup.currentFileMissing')}</p>}
      {rows.map((r, i) =>
        !only || r.group ? <Row row={r} key={i} active={!!r.group && r.group === active} /> : null,
      )}
    </div>
  );
}
