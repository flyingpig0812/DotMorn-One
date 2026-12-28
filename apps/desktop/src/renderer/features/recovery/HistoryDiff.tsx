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
    <div className={'diff-line ' + kind + (active ? ' focused' : '')} data-hunk={group} aria-label={label}>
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
  left = '历史版本',
  right = '当前文件',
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
  if (history === null) return <p className="history-summary">仅显示文件摘要。请单独选择文本文件查看逐行差异。</p>;
  if (!rows)
    return (
      <div className="history-summary">
        文件较大，已停止逐行比较。可恢复为副本后查看全文。
        <details>
          <summary>查看前 4000 个字符</summary>
          <p>{left}</p>
          <pre>{history.slice(0, 4000)}</pre>
          <p>{right}</p>
          <pre>{current?.slice(0, 4000) ?? '当前文件不存在'}</pre>
        </details>
      </div>
    );
  return (
    <div className="history-compare" ref={host}>
      <div className="diff-sticky">
        <div className="diff-tools">
          <label>
            <input type="checkbox" disabled={!count} checked={only} onChange={(e) => filter(e.target.checked)} />
            只看差异
          </label>
          <span role="status">
            {count ? active + ' / ' + count + ' 处变更' : data.changed ? '文件字节不同' : '无差异'}
          </span>
          <button
            className="icon-button"
            title="上一个差异"
            aria-label="上一个差异"
            disabled={!count}
            onClick={() => select(active === 1 ? count : active - 1)}
          >
            <ArrowUp size={14} />
          </button>
          <button
            className="icon-button"
            title="下一个差异"
            aria-label="下一个差异"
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
        <div className="diff-legend">− 删除　+ 新增　相邻的 − 和 + 表示修改</div>
      </div>
      {current === null && <p>当前文件不存在</p>}
      {rows.map((r, i) =>
        !only || r.group ? <Row row={r} key={i} active={!!r.group && r.group === active} /> : null,
      )}
    </div>
  );
}
