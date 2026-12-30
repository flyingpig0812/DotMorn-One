import { tr, uiLabel } from '../../../i18n/index.ts';
import { ExternalLink, FileText, FolderClosed } from 'lucide-react';
import { DiagramView } from '../diagrams/DiagramViewport.tsx';
import { canvasColor, safeVaultPath, safeHttpUrl, edgeAnchor, type CanvasProps } from './canvasModel.ts';
import type { CanvasModel } from './useCanvas.ts';

type Props = { canvasModel: CanvasModel; props: CanvasProps };
export function CanvasBoard({ canvasModel, props }: Props) {
  const {
    view,
    board,
    markerId,
    byId,
    selectedEdgeId,
    setSelectedEdgeId,
    setSelected,
    nodes,
    backgrounds,
    selected,
    pick,
    connect,
    drag,
    setDragged,
    finish,
    mutateNode,
    resize,
    resizeMove,
    finishResize,
    setResized,
  } = canvasModel;
  const { disabled, openFile, openLink } = props;
  return (
    <>
      <DiagramView view={view} label={tr('canvas.canvasWorkspace')}>
        <svg className="diagram-lines canvas-lines" width="1" height="1" data-no-pan aria-label={tr('canvas.canvasConnections')}>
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
                  aria-label={tr('canvas.selectConnection') + ' ' + (edge.label || '')}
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
                    : tr('canvas.unsupportedCard') + ' ' + node.type;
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
                aria-label={tr('database.select') + ' ' + uiLabel(title)}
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
                {uiLabel(title)}
              </button>
              {node.type === 'text' ? (
                <textarea
                  aria-label={tr('canvas.cardText')}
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
                  {node.label || tr('database.grouping')}
                  {node.background && !background && <small>{tr('canvas.background')} {node.background}</small>}
                </div>
              ) : (
                <div className="canvas-unknown-body">{tr('canvas.thisVersionPreservesAndDisplays')}{node.type}{tr('canvas.nodeData')}</div>
              )}
              {selected === node.id && (
                <button
                  className="canvas-resize"
                  aria-label={tr('canvas.resizeCard')}
                  title={tr('canvas.dragToResize')}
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
    </>
  );
}
