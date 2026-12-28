import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { parseCanvas, type CanvasData, type CanvasEdge, type CanvasNode } from '../../../shared/workbench.ts';
import { type Point, useView } from '../diagrams/DiagramViewport.tsx';
import { newId, Drag, Resize, safeVaultPath, safeHttpUrl, type CanvasProps } from './canvasModel.ts';

export function useCanvas(props: CanvasProps) {
  const { loadImage, text, focusId, change, disabled } = props;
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

  if (!data) return null;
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
  return {
    nodes,
    connect,
    board,
    add,
    file,
    setFile,
    link,
    setLink,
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
    markerId,
    byId,
    selectedEdgeId,
    backgrounds,
    pick,
    drag,
    setDragged,
    finish,
    resize,
    resizeMove,
    finishResize,
    setResized,
  };
}
export type CanvasModel = NonNullable<ReturnType<typeof useCanvas>>;
