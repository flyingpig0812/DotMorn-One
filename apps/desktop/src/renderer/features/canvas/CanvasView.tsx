import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, FileText, FolderClosed, Link2, Plus, Trash2 } from 'lucide-react';
import type { NoteChoice } from '../../../shared/contracts.ts';
import { parseCanvas, type CanvasData, type CanvasEdge, type CanvasNode } from '../../../shared/workbench.ts';
import { type Point, useView, DiagramView, ZoomButtons } from '../diagrams/DiagramViewport.tsx';
function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (item) => item.toString(16).padStart(2, '0')).join(
    '',
  );
}

type Drag = { id: string; x: number; y: number; start: Point; position: Point };
type Resize = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  size: { width: number; height: number };
};

const canvasPalette: Record<string, string> = {
  '1': '#e06c75',
  '2': '#d99b54',
  '3': '#d3bd64',
  '4': '#7db881',
  '5': '#69b5c5',
  '6': '#a98bd4',
};

function canvasColor(value?: string) {
  return value ? (canvasPalette[value] ?? value) : undefined;
}

function safeVaultPath(value: string) {
  return (
    Boolean(value) &&
    !value.startsWith('/') &&
    !/[\\:\u0000-\u001f]/u.test(value) &&
    value.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

function safeHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function edgeAnchor(node: CanvasNode, side: string | undefined, fallback: string) {
  switch (side ?? fallback) {
    case 'top':
      return { x: node.x + node.width / 2, y: node.y };
    case 'bottom':
      return { x: node.x + node.width / 2, y: node.y + node.height };
    case 'left':
      return { x: node.x, y: node.y + node.height / 2 };
    default:
      return { x: node.x + node.width, y: node.y + node.height / 2 };
  }
}

export function CanvasView({
  focusId,
  text,
  notes,
  disabled,
  change,
  openFile,
  openLink,
  loadImage,
}: {
  focusId?: string;
  text: string;
  notes: NoteChoice[];
  disabled: boolean;
  change: (text: string) => void;
  openFile: (path: string, subpath?: string) => void;
  openLink: (url: string) => void;
  loadImage: (path: string) => Promise<string | null>;
}) {
  const view = useView();
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connect, setConnect] = useState<string | null>(null);
  const [file, setFile] = useState('');
  const [link, setLink] = useState('https://');
  const drag = useRef<Drag | null>(null);
  const resize = useRef<Resize | null>(null);
  const markerId = useRef('canvas-arrow-' + newId()).current;
  const loadImageRef = useRef(loadImage);
  loadImageRef.current = loadImage;
  const [dragged, setDragged] = useState<{ id: string; position: Point } | null>(null);
  const [resized, setResized] = useState<{ id: string; size: { width: number; height: number } } | null>(null);
  const [backgrounds, setBackgrounds] = useState<Record<string, string>>({});
  const data = useMemo(() => {
    try {
      return parseCanvas(text);
    } catch {
      return null;
    }
  }, [text]);
  useEffect(() => {
    const item = data?.nodes.find((n) => n.id === focusId);
    if (!item) return;
    setSelected(item.id);
    view.setPosition({ x: -item.x * view.scale + 32, y: -item.y * view.scale + 32 });
  }, [focusId]);
  const backgroundKey =
    data?.nodes
      .filter((node) => node.type === 'group' && node.background)
      .map((node) => node.id + '\0' + node.background)
      .join('\u0001') ?? '';
  useEffect(() => {
    if (!data?.nodes.some((node) => node.id === selected)) setSelected(null);
  }, [data, selected]);
  useEffect(() => {
    if (!data?.edges.some((edge) => edge.id === selectedEdgeId)) setSelectedEdgeId(null);
  }, [data, selectedEdgeId]);
  useEffect(() => {
    const groups =
      data?.nodes.filter((node) => node.type === 'group' && typeof node.background === 'string') ?? [];
    if (!groups.length) {
      setBackgrounds({});
      return;
    }
    let active = true;
    void Promise.all(
      groups.map(async (node) => {
        const path = node.background!;
        const source = safeVaultPath(path) ? await loadImageRef.current(path) : null;
        return [node.id, source] as const;
      }),
    ).then((items) => {
      if (active)
        setBackgrounds(
          Object.fromEntries(items.filter((item): item is readonly [string, string] => Boolean(item[1]))),
        );
    });
    return () => {
      active = false;
    };
  }, [backgroundKey]);

  if (!data) return <p className="canvas-error">此白板格式无法打开。原文件已保留。</p>;
  const board: CanvasData = data;

  function update(value: CanvasData) {
    change(JSON.stringify(value, null, 2) + '\n');
  }

  const selectedNode = board.nodes.find((node) => node.id === selected) ?? null;
  const selectedEdge = board.edges.find((edge) => edge.id === selectedEdgeId) ?? null;

  function mutateNode(id: string, patch: Partial<CanvasNode>) {
    update({ ...board, nodes: board.nodes.map((node) => (node.id === id ? { ...node, ...patch } : node)) });
  }

  function mutateEdge(id: string, patch: Partial<CanvasEdge>) {
    update({ ...board, edges: board.edges.map((edge) => (edge.id === id ? { ...edge, ...patch } : edge)) });
  }

  function add(type: 'text' | 'file' | 'link' | 'group') {
    if (
      disabled ||
      board.nodes.length >= 500 ||
      (type === 'file' && !safeVaultPath(file)) ||
      (type === 'link' && !safeHttpUrl(link.trim()))
    )
      return;
    const index = board.nodes.length;
    const card: CanvasNode = {
      id: newId(),
      type,
      x: Math.round(-view.position.x / view.scale - 110 + (index % 2) * 250),
      y: Math.round(-view.position.y / view.scale - 70 + Math.floor(index / 2) * 180),
      width: 220,
      height: 140,
      ...(type === 'text'
        ? { text: '' }
        : type === 'file'
          ? { file }
          : type === 'link'
            ? { url: link.trim() }
            : { label: '分组', backgroundStyle: 'cover' }),
    };
    update({ ...board, nodes: [...board.nodes, card] });
    setSelected(card.id);
    setSelectedEdgeId(null);
    if (type === 'link') setLink('https://');
  }

  function pick(id: string) {
    if (disabled) return;
    if (connect && connect !== id && board.edges.length < 2000) {
      let created: string | null = null;
      if (!board.edges.some((edge) => edge.fromNode === connect && edge.toNode === id)) {
        const edge: CanvasEdge = { id: newId(), fromNode: connect, toNode: id, fromSide: 'right', toSide: 'left' };
        update({ ...board, edges: [...board.edges, edge] });
        created = edge.id;
      }
      setSelectedEdgeId(created);
      setConnect(null);
      setSelected(id);
      return;
    }
    setSelected(id);
    setSelectedEdgeId(null);
  }

  function finish() {
    const move = drag.current;
    drag.current = null;
    setDragged(null);
    if (disabled || !move || (move.position.x === move.start.x && move.position.y === move.start.y)) return;
    update({
      ...board,
      nodes: board.nodes.map((node) => (node.id === move.id ? { ...node, ...move.position } : node)),
    });
  }

  function resizeMove(event: ReactPointerEvent<HTMLButtonElement>, node: CanvasNode) {
    const active = resize.current;
    if (!active || active.id !== node.id) return;
    active.size = {
      width: Math.max(120, Math.round(active.width + (event.clientX - active.x) / view.scale)),
      height: Math.max(80, Math.round(active.height + (event.clientY - active.y) / view.scale)),
    };
    setResized({ id: node.id, size: active.size });
  }

  function finishResize() {
    const active = resize.current;
    resize.current = null;
    setResized(null);
    if (active && (active.size.width !== active.width || active.size.height !== active.height)) {
      mutateNode(active.id, active.size);
    }
  }

  function reorder(direction: 'front' | 'back') {
    if (!selectedNode || disabled) return;
    const rest = board.nodes.filter((node) => node.id !== selectedNode.id);
    update({ ...board, nodes: direction === 'front' ? [...rest, selectedNode] : [selectedNode, ...rest] });
  }

  const nodes = board.nodes.map((node) => ({
    ...node,
    ...(node.id === dragged?.id ? dragged.position : {}),
    ...(node.id === resized?.id ? resized.size : {}),
  }));
  const byId = new Map(nodes.map((node) => [node.id, node]));

  return (
    <section className="diagram" aria-label="白板">
      <div className="diagram-tools canvas-tools">
        <button className="button" disabled={disabled || board.nodes.length >= 500} onClick={() => add('text')}>
          <Plus size={15} />
          文本卡
        </button>
        <select aria-label="选择要添加的笔记" value={file} onChange={(event) => setFile(event.target.value)}>
          <option value="">选择笔记</option>
          {notes.map((note) => (
            <option key={note.path} value={note.path}>
              {note.path}
            </option>
          ))}
        </select>
        <input
          aria-label="附件或文件路径"
          placeholder="或输入库内文件路径"
          value={file}
          onChange={(event) => setFile(event.target.value)}
        />
        <button
          className="button"
          disabled={disabled || !safeVaultPath(file) || board.nodes.length >= 500}
          onClick={() => add('file')}
        >
          <FileText size={15} />
          文件卡
        </button>
        <input
          aria-label="链接地址"
          placeholder="https://…"
          value={link}
          onChange={(event) => setLink(event.target.value)}
        />
        <button
          className="button"
          disabled={disabled || !safeHttpUrl(link.trim()) || board.nodes.length >= 500}
          onClick={() => add('link')}
        >
          <ExternalLink size={15} />
          链接卡
        </button>
        <button className="button" disabled={disabled || board.nodes.length >= 500} onClick={() => add('group')}>
          <FolderClosed size={15} />
          分组卡
        </button>
        <button
          className="button"
          aria-pressed={Boolean(connect)}
          disabled={disabled || (!selected && !connect)}
          onClick={() => setConnect(connect ? null : selected)}
        >
          <Link2 size={15} />
          {connect ? '取消连线' : '连线'}
        </button>
        {selectedNode && (
          <div className="canvas-selection" aria-label="选中卡片属性">
            <label>
              颜色{' '}
              <select
                aria-label="卡片颜色"
                disabled={disabled}
                value={selectedNode.color ?? ''}
                onChange={(event) => mutateNode(selectedNode.id, { color: event.target.value || undefined })}
              >
                <option value="">默认</option>
                {selectedNode.color?.startsWith('#') && <option value={selectedNode.color}>自定义</option>}
                {Object.entries(canvasPalette).map(([key, color]) => (
                  <option key={key} value={key} style={{ color }}>
                    颜色 {key}
                  </option>
                ))}
              </select>
              <input
                type="color"
                aria-label="自定义卡片颜色"
                disabled={disabled}
                value={selectedNode.color?.startsWith('#') ? selectedNode.color : '#ffffff'}
                onChange={(event) => mutateNode(selectedNode.id, { color: event.target.value })}
              />
            </label>
            <button
              className="icon-button"
              aria-label="置于底层"
              title="置于底层"
              disabled={disabled || board.nodes[0]?.id === selectedNode.id}
              onClick={() => reorder('back')}
            >
              <ArrowDown size={15} />
            </button>
            <button
              className="icon-button"
              aria-label="置于顶层"
              title="置于顶层"
              disabled={disabled || board.nodes.at(-1)?.id === selectedNode.id}
              onClick={() => reorder('front')}
            >
              <ArrowUp size={15} />
            </button>
            {selectedNode.type === 'file' && (
              <label>
                子路径{' '}
                <input
                  aria-label="文件子路径"
                  placeholder="#标题或块"
                  disabled={disabled}
                  value={selectedNode.subpath ?? ''}
                  onChange={(event) => mutateNode(selectedNode.id, { subpath: event.target.value || undefined })}
                />
              </label>
            )}
            {selectedNode.type === 'group' && (
              <>
                <label>
                  标题{' '}
                  <input
                    aria-label="分组标题"
                    disabled={disabled}
                    value={selectedNode.label ?? ''}
                    onChange={(event) => mutateNode(selectedNode.id, { label: event.target.value || undefined })}
                  />
                </label>
                <label>
                  背景图{' '}
                  <input
                    aria-label="分组背景图"
                    disabled={disabled}
                    value={selectedNode.background ?? ''}
                    onChange={(event) =>
                      mutateNode(selectedNode.id, { background: event.target.value || undefined })
                    }
                  />
                </label>
                <label>
                  背景样式{' '}
                  <select
                    aria-label="分组背景样式"
                    disabled={disabled}
                    value={selectedNode.backgroundStyle ?? 'cover'}
                    onChange={(event) =>
                      mutateNode(selectedNode.id, {
                        backgroundStyle: event.target.value as 'cover' | 'ratio' | 'repeat',
                      })
                    }
                  >
                    <option value="cover">填满</option>
                    <option value="ratio">保持比例</option>
                    <option value="repeat">平铺</option>
                  </select>
                </label>
              </>
            )}
          </div>
        )}
        {selectedEdge && (
          <div className="canvas-selection" aria-label="选中连线属性">
            <label>
              颜色{' '}
              <select
                aria-label="连线颜色"
                disabled={disabled}
                value={selectedEdge.color ?? ''}
                onChange={(event) => mutateEdge(selectedEdge.id, { color: event.target.value || undefined })}
              >
                <option value="">默认</option>
                {selectedEdge.color?.startsWith('#') && <option value={selectedEdge.color}>自定义</option>}
                {Object.entries(canvasPalette).map(([key, color]) => (
                  <option key={key} value={key} style={{ color }}>
                    颜色 {key}
                  </option>
                ))}
              </select>
              <input
                type="color"
                aria-label="自定义连线颜色"
                disabled={disabled}
                value={selectedEdge.color?.startsWith('#') ? selectedEdge.color : '#ffffff'}
                onChange={(event) => mutateEdge(selectedEdge.id, { color: event.target.value })}
              />
            </label>
            <label>
              标签{' '}
              <input
                aria-label="连线标签"
                disabled={disabled}
                value={selectedEdge.label ?? ''}
                onChange={(event) => mutateEdge(selectedEdge.id, { label: event.target.value || undefined })}
              />
            </label>
            <label>
              起点{' '}
              <select
                aria-label="连线起点"
                disabled={disabled}
                value={selectedEdge.fromSide ?? 'right'}
                onChange={(event) =>
                  mutateEdge(selectedEdge.id, { fromSide: event.target.value as CanvasEdge['fromSide'] })
                }
              >
                {['top', 'right', 'bottom', 'left'].map((side) => (
                  <option key={side} value={side}>
                    {side}
                  </option>
                ))}
              </select>
            </label>
            <label>
              终点{' '}
              <select
                aria-label="连线终点"
                disabled={disabled}
                value={selectedEdge.toSide ?? 'left'}
                onChange={(event) =>
                  mutateEdge(selectedEdge.id, { toSide: event.target.value as CanvasEdge['toSide'] })
                }
              >
                {['top', 'right', 'bottom', 'left'].map((side) => (
                  <option key={side} value={side}>
                    {side}
                  </option>
                ))}
              </select>
            </label>
            <label>
              起点箭头{' '}
              <select
                aria-label="连线起点箭头"
                disabled={disabled}
                value={selectedEdge.fromEnd ?? 'none'}
                onChange={(event) =>
                  mutateEdge(selectedEdge.id, { fromEnd: event.target.value as CanvasEdge['fromEnd'] })
                }
              >
                <option value="none">无</option>
                <option value="arrow">箭头</option>
              </select>
            </label>
            <label>
              终点箭头{' '}
              <select
                aria-label="连线终点箭头"
                disabled={disabled}
                value={selectedEdge.toEnd ?? 'arrow'}
                onChange={(event) =>
                  mutateEdge(selectedEdge.id, { toEnd: event.target.value as CanvasEdge['toEnd'] })
                }
              >
                <option value="none">无</option>
                <option value="arrow">箭头</option>
              </select>
            </label>
          </div>
        )}
        <button
          className="icon-button"
          title={selectedEdge ? '删除选中连线' : '删除选中卡片'}
          aria-label={selectedEdge ? '删除选中连线' : '删除选中卡片'}
          disabled={disabled || (!selected && !selectedEdge)}
          onClick={() => {
            if (selectedEdge) {
              update({ ...board, edges: board.edges.filter((edge) => edge.id !== selectedEdge.id) });
              setSelectedEdgeId(null);
            } else if (selected) {
              update({
                ...board,
                nodes: board.nodes.filter((node) => node.id !== selected),
                edges: board.edges.filter((edge) => edge.fromNode !== selected && edge.toNode !== selected),
              });
              setSelected(null);
            }
            setConnect(null);
          }}
        >
          <Trash2 size={15} />
        </button>
        <ZoomButtons view={view} />
      </div>
      <DiagramView view={view} label="白板画布">
        <svg className="diagram-lines canvas-lines" width="1" height="1" data-no-pan aria-label="白板连线">
          <defs>
            {board.edges.map((edge, index) => (
              <marker
                key={edge.id}
                id={markerId + '-' + index}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill={canvasColor(edge.color) ?? 'var(--diagram-line)'} />
              </marker>
            ))}
          </defs>
          {board.edges.map((edge, index) => {
            const a = byId.get(edge.fromNode);
            const b = byId.get(edge.toNode);
            if (!a || !b) return null;
            const start = edgeAnchor(a, edge.fromSide, 'right');
            const end = edgeAnchor(b, edge.toSide, 'left');
            const color = canvasColor(edge.color);
            const id = markerId + '-' + index;
            return (
              <g key={edge.id}>
                <line
                  role="button"
                  tabIndex={0}
                  aria-label={'选择连线 ' + (edge.label || '')}
                  className={'canvas-edge' + (selectedEdgeId === edge.id ? ' line-active' : '')}
                  x1={start.x}
                  y1={start.y}
                  x2={end.x}
                  y2={end.y}
                  stroke={color}
                  markerStart={edge.fromEnd === 'arrow' ? 'url(#' + id + ')' : undefined}
                  markerEnd={(edge.toEnd ?? 'arrow') === 'arrow' ? 'url(#' + id + ')' : undefined}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => {
                    setSelectedEdgeId(edge.id);
                    setSelected(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      setSelectedEdgeId(edge.id);
                      setSelected(null);
                    }
                  }}
                />
                {edge.label && (
                  <text className="canvas-edge-label" x={(start.x + end.x) / 2} y={(start.y + end.y) / 2 - 7}>
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {nodes.map((node) => {
          const background = backgrounds[node.id];
          const backgroundStyle = node.backgroundStyle ?? 'cover';
          const color = canvasColor(node.color);
          const known = ['text', 'file', 'link', 'group'].includes(node.type);
          const title =
            node.type === 'text'
              ? '文本卡'
              : node.type === 'file'
                ? '文件卡'
                : node.type === 'link'
                  ? '链接卡'
                  : node.type === 'group'
                    ? '分组卡'
                    : '未支持卡片 ' + node.type;
          return (
            <div
              key={node.id}
              data-no-pan
              className={
                'canvas-card' +
                (selected === node.id ? ' current' : '') +
                (node.type === 'group' ? ' canvas-group' : '') +
                (!known ? ' canvas-unknown' : '')
              }
              style={{
                left: node.x,
                top: node.y,
                width: node.width,
                height: node.height,
                backgroundColor: color ? 'color-mix(in srgb, ' + color + ' 18%, var(--panel))' : undefined,
                borderColor: selected === node.id ? undefined : color,
                backgroundImage: background
                  ? 'linear-gradient(#0002, #0002), url("' + background + '")'
                  : undefined,
                backgroundSize:
                  backgroundStyle === 'cover' ? '100% 100%' : backgroundStyle === 'ratio' ? 'contain' : 'auto',
                backgroundRepeat: backgroundStyle === 'repeat' ? 'repeat' : 'no-repeat',
              }}
            >
              <button
                className="card-handle"
                aria-label={'选择' + title}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') pick(node.id);
                }}
                onPointerDown={(event) => {
                  if (event.button !== 0 || disabled) return;
                  pick(node.id);
                  if (connect) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  const start = { x: node.x, y: node.y };
                  drag.current = { id: node.id, x: event.clientX, y: event.clientY, start, position: start };
                }}
                onPointerMove={(event) => {
                  const active = drag.current;
                  if (!active || active.id !== node.id) return;
                  active.position = {
                    x: Math.round(active.start.x + (event.clientX - active.x) / view.scale),
                    y: Math.round(active.start.y + (event.clientY - active.y) / view.scale),
                  };
                  setDragged({ id: node.id, position: active.position });
                }}
                onPointerUp={finish}
                onPointerCancel={() => {
                  drag.current = null;
                  setDragged(null);
                }}
              >
                {title}
              </button>
              {node.type === 'text' ? (
                <textarea
                  aria-label="卡片文本"
                  value={node.text ?? ''}
                  readOnly={disabled}
                  onChange={(event) => {
                    const content = event.target.value;
                    mutateNode(node.id, { text: content });
                  }}
                />
              ) : node.type === 'file' ? (
                <button
                  className="canvas-file"
                  disabled={!node.file || !safeVaultPath(node.file) || disabled}
                  title={node.file}
                  onClick={() => {
                    if (node.file && safeVaultPath(node.file)) openFile(node.file, node.subpath);
                  }}
                >
                  <FileText size={16} />
                  <span>{node.file}</span>
                  {node.subpath && <small>{node.subpath}</small>}
                </button>
              ) : node.type === 'link' ? (
                <button
                  className="canvas-file"
                  disabled={!safeHttpUrl(node.url ?? '') || disabled}
                  title={node.url}
                  onClick={() => {
                    if (node.url) openLink(node.url);
                  }}
                >
                  <ExternalLink size={16} />
                  <span>{node.url}</span>
                </button>
              ) : node.type === 'group' ? (
                <div className="canvas-group-body">
                  <FolderClosed size={16} />
                  {node.label || '分组'}
                  {node.background && !background && <small>背景：{node.background}</small>}
                </div>
              ) : (
                <div className="canvas-unknown-body">此版本保留并显示「{node.type}」节点数据。</div>
              )}
              {selected === node.id && (
                <button
                  className="canvas-resize"
                  aria-label="调整卡片大小"
                  title="拖动调整大小"
                  disabled={disabled}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    if (event.button !== 0 || disabled) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    resize.current = {
                      id: node.id,
                      x: event.clientX,
                      y: event.clientY,
                      width: node.width,
                      height: node.height,
                      size: { width: node.width, height: node.height },
                    };
                  }}
                  onPointerMove={(event) => resizeMove(event, node)}
                  onPointerUp={finishResize}
                  onPointerCancel={() => {
                    resize.current = null;
                    setResized(null);
                  }}
                />
              )}
            </div>
          );
        })}
      </DiagramView>
      {!nodes.length && <p className="diagram-empty">添加文本卡、文件卡、链接卡或分组卡开始整理。</p>}
      {connect && <p className="diagram-empty connect-tip">选择另一张卡片完成连线。</p>}
      <div className="diagram-count">
        {nodes.length} 张卡片 · {board.edges.length} 条连线
      </div>
    </section>
  );
}
