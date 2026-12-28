import { ArrowDown, ArrowUp, ExternalLink, FileText, FolderClosed, Link2, Plus, Trash2 } from 'lucide-react';
import { type CanvasEdge } from '../../../shared/workbench.ts';
import { ZoomButtons } from '../diagrams/DiagramViewport.tsx';
import { canvasPalette, safeVaultPath, safeHttpUrl, type CanvasProps } from './canvasModel.ts';
import type { CanvasModel } from './useCanvas.ts';

type Props = { props: CanvasProps; canvasModel: CanvasModel };
export function CanvasToolbar({ props, canvasModel }: Props) {
  const { disabled, notes } = props;
  const {
    board,
    add,
    file,
    setFile,
    link,
    setLink,
    connect,
    selected,
    setConnect,
    selectedNode,
    mutateNode,
    reorder,
    selectedEdge,
    mutateEdge,
    update,
    setSelectedEdgeId,
    setSelected,
    view,
  } = canvasModel;
  return (
    <>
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
    </>
  );
}
