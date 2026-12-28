import { useState } from 'react';
import type { GitConflict, GitHistory, GitHistoryVersion, GitState } from '../../../shared/workbench.ts';

export function useGitState() {
  const [gitState, setGitState] = useState<GitState | null>(null);
  const [gitNotice, setGitNotice] = useState('');
  const [gitDiff, setGitDiff] = useState<{ path: string; text: string } | null>(null);
  const [gitConflict, setGitConflict] = useState<GitConflict | null>(null);
  const [gitHistory, setGitHistory] = useState<{ file: string; history: GitHistory } | null>(null);
  const [historyVersion, setHistoryVersion] = useState<GitHistoryVersion | null>(null);
  return {
    setGitNotice,
    setGitState,
    gitState,
    setGitConflict,
    gitConflict,
    setHistoryVersion,
    setGitHistory,
    gitHistory,
    historyVersion,
    setGitDiff,
    gitDiff,
    gitNotice,
  };
}
export type GitStateModel = ReturnType<typeof useGitState>;
