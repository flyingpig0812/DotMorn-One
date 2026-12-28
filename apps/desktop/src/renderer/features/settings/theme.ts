import darkSyntax from 'highlight.js/styles/github-dark-dimmed.css?inline';
import lightSyntax from 'highlight.js/styles/github.css?inline';
import { themeColors, type Theme } from '../../../shared/theme.ts';

const syntax = document.createElement('style');
syntax.id = 'dt-syntax';

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const palette = themeColors[theme];
  root.dataset.theme = theme;
  root.dataset.mode = palette.mode;
  root.style.setProperty('--paper', palette.paper);
  root.style.setProperty('--panel', palette.panel);
  root.style.setProperty('--text', palette.text);
  syntax.textContent = palette.mode === 'light' ? lightSyntax : darkSyntax;
  if (!syntax.isConnected) document.head.append(syntax);
}
