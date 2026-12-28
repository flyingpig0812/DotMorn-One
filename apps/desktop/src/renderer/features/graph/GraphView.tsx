import { useEffect, useMemo, useRef, useState } from 'react';
import { type GraphData } from '../../../shared/workbench.ts';
import { origin, type Point, useView, DiagramView, ZoomButtons } from '../diagrams/DiagramViewport.tsx';
export function GraphView({
  data,
  focus: initialFocus,
  open,
}: {
  data: GraphData | null;
  focus: string | null;
  open: (path: string) => void;
}) {
  const view = useView();
  const [focus, center] = useState(initialFocus),
    [depth, levels] = useState(1),
    [direction, dir] = useState('双向'),
    [by, group] = useState('目录'),
    [filter, pickGroup] = useState('');
  const category = (n: GraphData['notes'][number]) =>
    by === '标签' ? n.tags?.[0] || '无标签' : n.path.includes('/') ? n.path.split('/')[0] : '根目录';
  const groups = [...new Set(data?.notes.map(category))];
  const color = (k: string) => 'hsl(' + ((groups.indexOf(k) * 137) % 360) + ' 58% 60%)';
  const [local, setLocal] = useState(Boolean(focus));
  const graphHost = useRef<HTMLElement>(null);
  const [hideIsolated, setHideIsolated] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const visible = useMemo(() => {
    const notes = data?.notes ?? [];
    const edges = data?.links ?? [];
    const connected = new Set(edges.flatMap(({ from, to }) => [from, to]));
    const near = new Set([focus]);
    if (focus && local) {
      let wave = new Set([focus]);
      for (let i = 0; i < depth; i++) {
        const next = new Set<string>();
        for (const edge of edges) {
          if (direction !== '入链' && wave.has(edge.from) && !near.has(edge.to)) next.add(edge.to);
          if (direction !== '出链' && wave.has(edge.to) && !near.has(edge.from)) next.add(edge.from);
        }
        next.forEach((x) => near.add(x));
        wave = next;
      }
    }
    const filtered = notes.filter(
      (item) =>
        (!filter || category(item) === filter) &&
        (!local || !focus || near.has(item.path)) &&
        (!hideIsolated || connected.has(item.path)),
    );
    const selected = filtered.slice(0, 300);
    const map = new Map<string, Point>();
    const ring = selected.filter((item) => !local || item.path !== focus);
    let placed = 0;
    let radius = 105;
    while (placed < ring.length) {
      const count = Math.min(Math.floor((2 * Math.PI * radius) / 142), ring.length - placed);
      for (let index = 0; index < count; index++) {
        const angle = (2 * Math.PI * index) / count - Math.PI / 2;
        const point =
          ring.length === 1 && !local ? origin : { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
        map.set(ring[placed + index].path, point);
      }
      placed += count;
      radius += 105;
    }
    if (local && focus && selected.some((item) => item.path === focus)) map.set(focus, origin);
    return {
      selected,
      map,
      total: filtered.length,
      radius,
      edges: edges.filter(({ from, to }) => map.has(from) && map.has(to)),
    };
  }, [data, focus, hideIsolated, local, by, filter, depth, direction]);

  useEffect(() => {
    const host = graphHost.current;
    if (!host) return;
    view.reset(Math.min(1, (Math.min(host.clientWidth, host.clientHeight) - 55) / (2 * visible.radius)));
  }, [focus, local, visible.radius]);

  return (
    <section ref={graphHost} className="diagram" aria-label="关系图谱">
      <div className="diagram-tools">
        <strong>关系图谱</strong>
        <div className="segmented">
          <button type="button" aria-pressed={!local} onClick={() => setLocal(false)}>
            全库
          </button>
          <button type="button" aria-pressed={local} disabled={!focus} onClick={() => setLocal(true)}>
            当前笔记
          </button>
        </div>
        {local ? (
          <>
            <select
              className="dt-input"
              aria-label="链路方向"
              value={direction}
              onChange={(e) => dir(e.target.value)}
            >
              {['双向', '入链', '出链'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <select
              className="dt-input"
              aria-label="图谱深度"
              value={depth}
              onChange={(e) => levels(+e.target.value)}
            >
              {[1, 2, 3, 4, 5].map((v) => (
                <option key={v} value={v}>
                  {v} 层
                </option>
              ))}
            </select>
          </>
        ) : (
          <>
            <select
              className="dt-input"
              aria-label="图谱分组"
              value={by}
              onChange={(e) => {
                group(e.target.value);
                pickGroup('');
              }}
            >
              <option>目录</option>
              <option>标签</option>
            </select>
            <select
              className="dt-input"
              aria-label="图例"
              style={{ maxWidth: 124 }}
              value={filter}
              onChange={(e) => pickGroup(e.target.value)}
            >
              <option value="">全部分组</option>
              {groups.map((k) => (
                <option key={k} style={{ color: color(k) }}>
                  {k}
                </option>
              ))}
            </select>
          </>
        )}
        <button
          className="button"
          onClick={() => {
            dir('双向');
            levels(1);
            group('目录');
            pickGroup('');
            center(initialFocus);
            setLocal(!!initialFocus);
            setHideIsolated(false);
          }}
        >
          还原
        </button>
        <label className="diagram-option">
          <input
            type="checkbox"
            checked={hideIsolated}
            onChange={(event) => setHideIsolated(event.target.checked)}
          />
          隐藏孤立笔记
        </label>
        <ZoomButtons view={view} />
      </div>
      <DiagramView view={view} label="笔记关系画布">
        <svg className="diagram-lines" width="1" height="1" aria-hidden="true">
          {visible.edges.map(({ from, to }) => {
            const a = visible.map.get(from)!;
            const b = visible.map.get(to)!;
            return (
              <line
                key={from + '\0' + to}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className={highlight === from || highlight === to ? 'line-active' : ''}
              />
            );
          })}
        </svg>
        {visible.selected.map((item) => {
          const point = visible.map.get(item.path)!;
          return (
            <button
              className={'graph-node' + (item.path === focus ? ' focus-node' : '')}
              key={item.path}
              style={{
                left: point.x,
                top: point.y,
                borderColor: color(category(item)),
                boxShadow: '0 0 0 1px ' + color(category(item)),
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                center(item.path);
                setLocal(true);
                pickGroup('');
              }}
              title={item.path + ' · ' + category(item) + ' · 右键聚焦'}
              data-no-pan
              onMouseEnter={() => setHighlight(item.path)}
              onMouseLeave={() => setHighlight(null)}
              onClick={() => open(item.path)}
            >
              {item.title}
            </button>
          );
        })}
      </DiagramView>
      {!visible.selected.length && (
        <p className="diagram-empty">{data ? '没有符合条件的笔记。' : '正在读取关系…'}</p>
      )}
      <div className="diagram-count">
        {visible.selected.length} 篇笔记 · {visible.edges.length} 条连线
        {visible.total > 300 && ' · 最多显示 300 篇'}
      </div>
    </section>
  );
}
