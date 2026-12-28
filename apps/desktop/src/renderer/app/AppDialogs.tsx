import type { Workbench } from './useWorkbench.ts';
import { SearchDialogs } from './SearchDialogs.tsx';
import { GitDialogs } from './GitDialogs.tsx';
import { FileDialogs } from './FileDialogs.tsx';
import { LibraryDialogs } from './LibraryDialogs.tsx';
import { PreferenceDialogs } from './PreferenceDialogs.tsx';
export function AppDialogs(workbench: Workbench) {
  return (
    <>
      <SearchDialogs {...workbench} />
      <GitDialogs {...workbench} />
      <FileDialogs {...workbench} />
      <LibraryDialogs {...workbench} />
      <PreferenceDialogs {...workbench} />
    </>
  );
}
