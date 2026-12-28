import { LinkChoices, SearchDialog } from '../features/knowledge/KnowledgePanels.tsx';
import type { Workbench } from './useWorkbench.ts';

export function SearchDialogs({ session, routes }: Pick<Workbench, 'session' | 'routes'>) {
  const { knowledgeStatePort, workspaceStatePort, libraryUiPort } = session;
  const { navigationPort } = routes;
  const { searchTag, shortcuts, setSearchTag, linkOptions, setLinkOptions } = knowledgeStatePort;
  const { workspace, index, workspaceRef } = workspaceStatePort;
  const { focusCard } = libraryUiPort;
  const { open } = navigationPort;
  return (
    <>
      {searchTag !== null && (
        <SearchDialog
          key={workspace?.root}
          initialTag={searchTag}
          recent={shortcuts.recent}
          index={index}
          close={() => setSearchTag(null)}
          open={(path, line, revision) => {
            if (workspaceRef.current?.root !== workspace?.root) return;
            setSearchTag(null);
            focusCard(undefined);
            void open(path, line, revision);
          }}
        />
      )}
      {linkOptions.length > 0 && (
        <LinkChoices
          options={linkOptions}
          close={() => setLinkOptions([])}
          open={(path) => {
            setLinkOptions([]);
            void open(path);
          }}
        />
      )}
    </>
  );
}
