import { platform as hostPlatform } from '../../../platform/index.ts';
import { useLayoutEffect, useReducer, useState } from 'react';
import type { EditorView } from 'codemirror';
import type { SaveSettings } from '../../../shared/drafts.ts';
import { AutoSave, type Editing, type SavePort } from './auto-save.ts';

type Host = {
  docs: () => Editing[];
  view: (doc: Editing) => EditorView | undefined | null;
  blocked: (commit: boolean) => boolean;
  save: SavePort['save'];
  warn: SavePort['warn'];
};

export function useAutoSave(settings: SaveSettings, host: Host): AutoSave {
  const [, repaint] = useReducer((n: number) => n + 1, 0);
  const port: SavePort = {
    api: hostPlatform.desktop,
    save: host.save,
    warn: host.warn,
    changed: repaint,
    blocked(doc, commit) {
      const view = host.view(doc);
      return host.blocked(commit) || !!view?.composing || view?.contentDOM.dataset.composing === 'true';
    },
    selection(doc) {
      const sel = host.view(doc)?.state.selection.main;
      return {
        cursor: Math.min(doc.text.length, sel?.head ?? 0),
        anchor: Math.min(doc.text.length, sel?.anchor ?? 0),
      };
    },
  };
  const [engine] = useState(() => new AutoSave(port));
  useLayoutEffect(() => {
    engine.connect(port);
    engine.sync(host.docs(), settings);
  });
  useLayoutEffect(() => () => engine.dispose(), [engine]);
  return engine;
}
