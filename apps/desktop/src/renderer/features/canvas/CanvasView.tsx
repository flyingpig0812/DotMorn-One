import { type CanvasProps } from './canvasModel.ts';
import { useCanvas } from './useCanvas.ts';
import { CanvasToolbar } from './CanvasToolbar.tsx';
import { CanvasBoard } from './CanvasBoard.tsx';

export function CanvasView(props: CanvasProps) {
  const canvasModel = useCanvas(props);
  if (!canvasModel) return <p className="canvas-error">此白板格式无法打开。原文件已保留。</p>;
  const { nodes, connect, board } = canvasModel;
  return (
    <section className="diagram" aria-label="白板">
      <CanvasToolbar props={props} canvasModel={canvasModel} />
      <CanvasBoard canvasModel={canvasModel} props={props} />
      {!nodes.length && <p className="diagram-empty">添加文本卡、文件卡、链接卡或分组卡开始整理。</p>}
      {connect && <p className="diagram-empty connect-tip">选择另一张卡片完成连线。</p>}
      <div className="diagram-count">
        {nodes.length} 张卡片 · {board.edges.length} 条连线
      </div>
    </section>
  );
}
