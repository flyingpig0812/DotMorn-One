export const themeColors = {
  dark: { name: '深色', mode: 'dark', paper: '#1c1c1c', panel: '#282828', text: '#dedede' },
  light: { name: '浅色', mode: 'light', paper: '#ffffff', panel: '#f4f4f4', text: '#242424' },
  lavender: { name: '浅紫', mode: 'light', paper: '#ffffff', panel: '#f2f3f7', text: '#20222b' },
} as const;

export type Theme = keyof typeof themeColors;
export type ThemeChoice = Theme | 'system';

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && Object.hasOwn(themeColors, value);
}
