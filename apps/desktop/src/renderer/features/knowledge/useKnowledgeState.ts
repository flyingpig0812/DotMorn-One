import { useRef, useState } from 'react';
import type { Backlink, NoteChoice } from '../../../shared/contracts.ts';
import type { GraphData } from '../../../shared/workbench.ts';

export function useKnowledgeState() {
  const [leftView, setLeftView] = useState<'files' | 'tags' | 'shortcuts'>('files');
  const [shortcuts, setShortcuts] = useState({ favorites: [] as string[], recent: [] as string[] });
  const shortcutsRef = useRef(shortcuts);
  const [rightView, setRightView] = useState<'outline' | 'backlinks' | 'out'>('outline');
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [searchTag, setSearchTag] = useState<string | null>(null);
  const [backlinks, setBacklinks] = useState<Backlink[]>([]);
  const [linkOptions, setLinkOptions] = useState<NoteChoice[]>([]);
  return {
    shortcutsRef,
    setShortcuts,
    setLeftView,
    setSearchTag,
    setGraph,
    setBacklinks,
    setLinkOptions,
    leftView,
    shortcuts,
    graph,
    rightView,
    setRightView,
    backlinks,
    searchTag,
    linkOptions,
  };
}
export type KnowledgeStateModel = ReturnType<typeof useKnowledgeState>;
