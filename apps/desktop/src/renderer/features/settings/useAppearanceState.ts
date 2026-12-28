import { platform as hostPlatform } from '../../../platform/index.ts';
import { useState } from 'react';
import { createThemeWriter } from './theme-save.ts';
import { initialLayout } from '../../../shared/preferences.ts';
import { useLocal } from '../../lib/local.ts';
import { type WorkbenchProps } from '../workspace/workbenchModel.ts';

export function useAppearanceState(props: WorkbenchProps) {
  const { initialTheme } = props;
  const [theme, setTheme] = useState(initialTheme);
  const [themeWriter] = useState(() => createThemeWriter((value) => hostPlatform.shell.setTheme(value)));
  const [appearance] = useLocal('appearance', initialLayout);
  const followSystem = appearance.system === true;
  return { setTheme, themeWriter, followSystem, theme };
}
export type AppearanceStateModel = ReturnType<typeof useAppearanceState>;
