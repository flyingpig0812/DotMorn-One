import { platform as hostPlatform } from '../../../platform/index.ts';
import { attachmentType } from '../../../shared/file-management.ts';
import { describe } from '../../../shared/errors.ts';
import type { WorkspaceStateModel } from '../workspace/useWorkspaceState.ts';
import type { NavigationModel } from '../workspace/useNavigation.ts';
import type { DraftStateModel } from '../editor/useDraftState.ts';
import type { WorkspaceDerivedModel } from '../workspace/useWorkspaceDerived.ts';
import type { KnowledgeStateModel } from './useKnowledgeState.ts';
import type { DocumentSaveModel } from '../editor/useDocumentSave.ts';
import type { TabStateModel } from '../tabs/useTabState.ts';

export function useNoteLinks(
  {
    workspaceStatePort,
    draftStatePort,
    knowledgeStatePort,
    tabStatePort,
  }: {
    workspaceStatePort: WorkspaceStateModel;
    draftStatePort: DraftStateModel;
    knowledgeStatePort: KnowledgeStateModel;
    tabStatePort: TabStateModel;
  },
  { navigationPort }: { navigationPort: NavigationModel },
  {
    workspaceDerivedPort,
    documentSavePort,
  }: { workspaceDerivedPort: WorkspaceDerivedModel; documentSavePort: DocumentSaveModel },
) {
  const { workspace, workspaceRef } = workspaceStatePort;
  const { open } = navigationPort;
  const { setMessage, draft, view } = draftStatePort;
  const { resolveWiki } = workspaceDerivedPort;
  const { setLinkOptions } = knowledgeStatePort;
  const { independent, panes } = documentSavePort;
  const { setMode } = tabStatePort;
  function followWiki(target: string) {
    const [name, fragment] = target.split('#');
    if (workspace && attachmentType(name)) {
      void hostPlatform.knowledge
        .catalog(workspace.root, false)
        .then((c) => {
          if (workspace.root !== workspaceRef.current?.root) return;
          const hits = c.files.filter((x) => x.path === name || x.path.endsWith('/' + name));
          const f = hits.find((x) => x.path === name) ?? (hits.length === 1 ? hits[0] : null);
          if (f) void open(f.path);
          else setMessage('请核对附件路径或重名文件');
        })
        .catch((e) => setMessage(describe(e)));
      return;
    }
    const matches = name
      ? resolveWiki(name.replace(/\.md$/i, ''))
      : draft
        ? [{ path: draft.path, title: draft.path }]
        : [];
    if (fragment && matches.length === 1) {
      const path = matches[0].path;
      const sourceRoot = workspaceRef.current?.root;
      const jump = async (text: string) => {
        const { outline } = await import('../editor/markdown.ts');
        if (sourceRoot !== workspaceRef.current?.root) return;
        const line = fragment.startsWith('^')
          ? text.split(/\r?\n/).findIndex((l) => l.trimEnd().endsWith(fragment)) + 1
          : outline(text).find((h) => h.text === fragment || h.id === fragment)?.line;
        if (line) void open(path, line);
        else setMessage('未找到目标章节或内容块');
      };
      if (draft?.path === path) void jump(draft.text).catch((e) => setMessage(describe(e)));
      else
        void hostPlatform.vault
          .read(path)
          .then((n) => n && jump(n.text))
          .catch((e) => setMessage(describe(e)));
      return;
    }
    if (matches.length === 0) setMessage('找不到链接目标：' + target);
    else if (matches.length === 1) void open(matches[0].path);
    else setLinkOptions(matches);
  }

  function followLink(href: string, source = draft?.path, doc = document) {
    if (!source) return;
    try {
      if (href.startsWith('#')) {
        doc.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ block: 'start' });
        return;
      }
      const relative = decodeURIComponent(href.split(/[?#]/)[0]);
      if (/[:\\]/.test(relative) || relative.startsWith('/')) return;
      if (!attachmentType(relative) && !/\.(md|canvas|pdf)$/i.test(relative)) return;
      const target = source.split('/').slice(0, -1);
      for (const segment of relative.split('/')) {
        if (segment === '..') {
          if (!target.length) return;
          target.pop();
        } else if (segment && segment !== '.') target.push(segment);
      }
      void open(target.join('/'));
    } catch {
      setMessage('无法识别该链接。');
    }
  }

  function jumpReference(from: number, to: number) {
    const page = independent,
      file = page ?? draft;
    if (!file || !file.path.toLowerCase().endsWith('.md')) return;
    const editor = page ? panes.editors.current.get(panes.focusId) : view.current;
    if (!editor || editor.state.sliceDoc() !== file.text) {
      setMessage('笔记内容已变化，请重新选择引用。');
      return;
    }
    if (page) panes.update(page, { mode: '源码' }, true);
    else {
      panes.focus();
      setMode('源码');
    }
    // Markdown 偏移包含 CRLF 中的回车，编辑器每行只计一个换行位置。
    const pos = (n: number) => file.text.slice(0, n).replace(/\r\n/g, '\n').length;
    const anchor = pos(from),
      head = pos(to);
    requestAnimationFrame(() => {
      if (!editor.dom.isConnected || editor.state.sliceDoc() !== file.text) return;
      editor.dispatch({ selection: { anchor, head }, scrollIntoView: true });
      editor.dom.ownerDocument.defaultView?.focus();
      editor.focus();
    });
  }
  return { followWiki, followLink, jumpReference };
}
export type NoteLinksModel = ReturnType<typeof useNoteLinks>;
