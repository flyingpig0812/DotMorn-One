import { type SyncPage } from '../sync/use-vault-sync.tsx';
import { initDisplay } from '../settings/settingsModel.ts';
import { useEffect, useState } from 'react';
import type { TaskItem } from '../../../shared/contracts.ts';
import { type CreateKind } from '../files/TreeTools.tsx';
import { type FileAction } from '../files/FileActions.tsx';

export function useLibraryUi() {
  const [origin, sourceView] = useState<{ task: TaskItem; text: string } | null>(null);
  const [historyOpen, historyVisible] = useState(false);
  const [versionFile, versionFor] = useState('');
  const [syncPage, startSyncPage] = useState<SyncPage>();
  const [remoteStart, selectRemote] = useState(false);
  const [tpl, libraryTemplates] = useState(false),
    [recentAt, recentMenu] = useState<{ x: number; y: number }>();
  const [settings, configure] = useState(false);
  useEffect(() => initDisplay(), []);
  const [createAs, setCreateAs] = useState<CreateKind | 'copy' | 'daily' | null>(null);
  const [name, setName] = useState('');
  const [createFolder, setCreateFolder] = useState('');
  const [fileAction, setFileAction] = useState<FileAction | null>(null);
  const [template, setTemplate] = useState('');

  const [cardFocus, focusCard] = useState<{ path: string; id: string }>();
  const [shareSource, sourceForShare] = useState<{ path: string; selection?: string }>();
  const [taskSeed, seed] = useState<string>();

  const [cloneURL, setCloneURL] = useState<string>();
  const [newLibrary, nameLibrary] = useState<{ name: string; sample: boolean }>();
  const [networkPage, setNetworkPage] = useState(false);
  const [indexPage, setIndexPage] = useState(false);
  useEffect(() => {
    if (!settings) {
      setIndexPage(false);
      setNetworkPage(false);
    }
  }, [settings]);
  return {
    createAs,
    settings,
    startSyncPage,
    configure,
    seed,
    setCreateAs,
    sourceForShare,
    focusCard,
    setCloneURL,
    nameLibrary,
    setFileAction,
    selectRemote,
    versionFor,
    historyVisible,
    setName,
    setTemplate,
    setCreateFolder,
    createFolder,
    name,
    template,
    fileAction,
    setNetworkPage,
    shareSource,
    sourceView,
    taskSeed,
    recentMenu,
    libraryTemplates,
    cardFocus,
    newLibrary,
    cloneURL,
    remoteStart,
    recentAt,
    setIndexPage,
    tpl,
    origin,
    historyOpen,
    versionFile,
    networkPage,
    indexPage,
    syncPage,
  };
}
export type LibraryUiModel = ReturnType<typeof useLibraryUi>;
