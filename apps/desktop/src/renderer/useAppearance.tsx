import { currentLayout } from './Settings.tsx';
import { useEffect } from 'react';
import { applyTheme } from './theme.ts';
import type { Theme,ThemeChoice } from '../shared/theme.ts';
import { writeLocal } from './local.ts';
import type { AppearanceStateModel } from './useAppearanceState.tsx';
import type { DraftStateModel } from './useDraftState.tsx';
import type { LibraryUiModel } from './useLibraryUi.tsx';

export function useAppearance({appearanceStatePort,draftStatePort,libraryUiPort}:{appearanceStatePort:AppearanceStateModel;draftStatePort:DraftStateModel;libraryUiPort:LibraryUiModel}){
const {setTheme,themeWriter,followSystem}=appearanceStatePort;
const {setMessage}=draftStatePort;
const {settings}=libraryUiPort;
function commitTheme(next: Theme) {
    applyTheme(next);
    setTheme(next);
    void themeWriter.save(next).catch(() => setMessage('本次主题切换未保存，重启后将恢复原主题。请检查配置目录后重试。'));
  }

  useEffect(() => {
    if (settings || !followSystem) return;
    const media = matchMedia('(prefers-color-scheme: light)');
    const sync = () => commitTheme(media.matches ? 'light' : 'dark');
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [settings, followSystem]);

  function selectTheme(choice: ThemeChoice) {
    if (!writeLocal('appearance', { ...currentLayout(), system: choice === 'system' })) {
      setMessage('无法保存主题偏好，请检查本机存储。');
      return;
    }
    if (choice !== 'system') commitTheme(choice);
  }
return {selectTheme};
}
export type AppearanceModel=ReturnType<typeof useAppearance>;

