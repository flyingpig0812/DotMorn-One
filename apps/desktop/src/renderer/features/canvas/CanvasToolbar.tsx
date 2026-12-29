import { tr } from '../../../i18n/index.ts';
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
          {tr('canvas.textCard')}
        </button>
        <select aria-label={tr('canvas.chooseANoteToAdd')} value={file} onChange={(event) => setFile(event.target.value)}>
          <option value="">{tr('canvas.selectNote')}</option>
          {notes.map((note) => (
            <option key={note.path} value={note.path}>
              {note.path}
            </option>
          ))}
        </select>
        <input
          aria-label={tr('canvas.attachmentOrFilePath')}
          placeholder={tr('canvas.orEnterAPathInsideTheVault')}
          value={file}
          onChange={(event) => setFile(event.target.value)}
        />
        <button
          className="button"
          disabled={disabled || !safeVaultPath(file) || board.nodes.length >= 500}
          onClick={() => add('file')}
        >
          <FileText size={15} />
          {tr('canvas.fileCard')}
        </button>
        <input
          aria-label={tr('canvas.linkUrl')}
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
          {tr('canvas.linkCard')}
        </button>
        <button className="button" disabled={disabled || board.nodes.length >= 500} onClick={() => add('group')}>
          <FolderClosed size={15} />
          {tr('canvas.group')}
        </button>
        <button
          className="button"
          aria-pressed={Boolean(connect)}
          disabled={disabled || (!selected && !connect)}
          onClick={() => setConnect(connect ? null : selected)}
        >
          <Link2 size={15} />
          {connect ? tr('canvas.cancelConnection') : tr('canvas.connect')}
        </button>
        {selectedNode && (
          <div className="canvas-selection" aria-label={tr('canvas.selectedCard')}>
            <label>
              {tr('canvas.color')}{' '}
              <select
                aria-label={tr('canvas.cardColor')}
                disabled={disabled}
                value={selectedNode.color ?? ''}
                onChange={(event) => mutateNode(selectedNode.id, { color: event.target.value || undefined })}
              >
                <option value="">{tr('canvas.default')}</option>
                {selectedNode.color?.startsWith('#') && <option value={selectedNode.color}>{tr('canvas.custom')}</option>}
                {Object.entries(canvasPalette).map(([key, color]) => (
                  <option key={key} value={key} style={{ color }}>
                    {tr('canvas.color')} {key}
                  </option>
                ))}
              </select>
              <input
                type="color"
                aria-label={tr('canvas.customCardColor')}
                disabled={disabled}
                value={selectedNode.color?.startsWith('#') ? selectedNode.color : '#ffffff'}
                onChange={(event) => mutateNode(selectedNode.id, { color: event.target.value })}
              />
            </label>
            <button
              className="icon-button"
              aria-label={tr('canvas.sendToBack')}
              title={tr('canvas.sendToBack')}
              disabled={disabled || board.nodes[0]?.id === selectedNode.id}
              onClick={() => reorder('back')}
            >
              <ArrowDown size={15} />
            </button>
            <button
              className="icon-button"
              aria-label={tr('canvas.bringToFront')}
              title={tr('canvas.bringToFront')}
              disabled={disabled || board.nodes.at(-1)?.id === selectedNode.id}
              onClick={() => reorder('front')}
            >
              <ArrowUp size={15} />
            </button>
            {selectedNode.type === 'file' && (
              <label>
                {tr('canvas.subpath')}{' '}
                <input
                  aria-label={tr('canvas.fileSubpath')}
                  placeholder={tr('canvas.headingOrBlock')}
                  disabled={disabled}
                  value={selectedNode.subpath ?? ''}
                  onChange={(event) => mutateNode(selectedNode.id, { subpath: event.target.value || undefined })}
                />
              </label>
            )}
            {selectedNode.type === 'group' && (
              <>
                <label>
                  {tr('canvas.heading')}{' '}
                  <input
                    aria-label={tr('canvas.groupTitle')}
                    disabled={disabled}
                    value={selectedNode.label ?? ''}
                    onChange={(event) => mutateNode(selectedNode.id, { label: event.target.value || undefined })}
                  />
                </label>
                <label>
                  {tr('canvas.backgroundImage')}{' '}
                  <input
                    aria-label={tr('canvas.groupBackground')}
                    disabled={disabled}
                    value={selectedNode.background ?? ''}
                    onChange={(event) =>
                      mutateNode(selectedNode.id, { background: event.target.value || undefined })
                    }
                  />
                </label>
                <label>
                  {tr('canvas.backgroundStyle')}{' '}
                  <select
                    aria-label={tr('canvas.groupBackgroundStyle')}
                    disabled={disabled}
                    value={selectedNode.backgroundStyle ?? 'cover'}
                    onChange={(event) =>
                      mutateNode(selectedNode.id, {
                        backgroundStyle: event.target.value as 'cover' | 'ratio' | 'repeat',
                      })
                    }
                  >
                    <option value="cover">{tr('canvas.fill')}</option>
                    <option value="ratio">{tr('canvas.keepAspectRatio')}</option>
                    <option value="repeat">{tr('canvas.tile')}</option>
                  </select>
                </label>
              </>
            )}
          </div>
        )}
        {selectedEdge && (
          <div className="canvas-selection" aria-label={tr('canvas.selectedConnection')}>
            <label>
              {tr('canvas.color')}{' '}
              <select
                aria-label={tr('canvas.connectionColor')}
                disabled={disabled}
                value={selectedEdge.color ?? ''}
                onChange={(event) => mutateEdge(selectedEdge.id, { color: event.target.value || undefined })}
              >
                <option value="">{tr('canvas.default')}</option>
                {selectedEdge.color?.startsWith('#') && <option value={selectedEdge.color}>{tr('canvas.custom')}</option>}
                {Object.entries(canvasPalette).map(([key, color]) => (
                  <option key={key} value={key} style={{ color }}>
                    {tr('canvas.color')} {key}
                  </option>
                ))}
              </select>
              <input
                type="color"
                aria-label={tr('canvas.customConnectionColor')}
                disabled={disabled}
                value={selectedEdge.color?.startsWith('#') ? selectedEdge.color : '#ffffff'}
                onChange={(event) => mutateEdge(selectedEdge.id, { color: event.target.value })}
              />
            </label>
            <label>
              {tr('canvas.tags')}{' '}
              <input
                aria-label={tr('canvas.connectionLabel')}
                disabled={disabled}
                value={selectedEdge.label ?? ''}
                onChange={(event) => mutateEdge(selectedEdge.id, { label: event.target.value || undefined })}
              />
            </label>
            <label>
              {tr('canvas.start')}{' '}
              <select
                aria-label={tr('canvas.connectionStart')}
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
              {tr('canvas.end')}{' '}
              <select
                aria-label={tr('canvas.connectionEnd')}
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
              {tr('canvas.startArrow')}{' '}
              <select
                aria-label={tr('canvas.connectionStartArrow')}
                disabled={disabled}
                value={selectedEdge.fromEnd ?? 'none'}
                onChange={(event) =>
                  mutateEdge(selectedEdge.id, { fromEnd: event.target.value as CanvasEdge['fromEnd'] })
                }
              >
                <option value="none">{tr('canvas.none')}</option>
                <option value="arrow">{tr('canvas.arrow')}</option>
              </select>
            </label>
            <label>
              {tr('canvas.endArrow')}{' '}
              <select
                aria-label={tr('canvas.connectionEndArrow')}
                disabled={disabled}
                value={selectedEdge.toEnd ?? 'arrow'}
                onChange={(event) =>
                  mutateEdge(selectedEdge.id, { toEnd: event.target.value as CanvasEdge['toEnd'] })
                }
              >
                <option value="none">{tr('canvas.none')}</option>
                <option value="arrow">{tr('canvas.arrow')}</option>
              </select>
            </label>
          </div>
        )}
        <button
          className="icon-button"
          title={selectedEdge ? tr('canvas.deleteSelectedConnection') : tr('canvas.deleteSelectedCard')}
          aria-label={selectedEdge ? tr('canvas.deleteSelectedConnection') : tr('canvas.deleteSelectedCard')}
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
