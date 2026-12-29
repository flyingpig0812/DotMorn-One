import { tr } from '../../../i18n/index.ts';
import { type CanvasProps } from './canvasModel.ts';
import { useCanvas } from './useCanvas.ts';
import { CanvasToolbar } from './CanvasToolbar.tsx';
import { CanvasBoard } from './CanvasBoard.tsx';

export function CanvasView(props: CanvasProps) {
  const canvasModel = useCanvas(props);
  if (!canvasModel) return <p className="canvas-error">{tr('canvas.cannotOpenThisCanvasFormatTheOriginal')}</p>;
  const { nodes, connect, board } = canvasModel;
  return (
    <section className="diagram" aria-label={tr('canvas.canvas')}>
      <CanvasToolbar props={props} canvasModel={canvasModel} />
      <CanvasBoard canvasModel={canvasModel} props={props} />
      {!nodes.length && <p className="diagram-empty">{tr('canvas.startByAddingATextCardFile')}</p>}
      {connect && <p className="diagram-empty connect-tip">{tr('canvas.selectAnotherCardToConnect')}</p>}
      <div className="diagram-count">
        {nodes.length} {tr('canvas.cards')} {board.edges.length} {tr('canvas.connections')}
      </div>
    </section>
  );
}
