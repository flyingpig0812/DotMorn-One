import { createRoot } from 'react-dom/client';

import { applyTheme } from './theme.ts';
import './styles.css';
import './themes/controls.css';
import './themes/lavender.css';

async function start() {
  if(window.trayMenu){
    document.documentElement.dataset.tray='true';
    const {TrayMenu}=await import('./TrayMenu.tsx');
    createRoot(document.getElementById('root')!).render(<TrayMenu/>);
    return;
  }
  const {App}=await import('./App.tsx');
  const initialTheme = await window.desktop.getTheme().catch(() => 'dark' as const);
  applyTheme(initialTheme);
  createRoot(document.getElementById('root')!).render(<App initialTheme={initialTheme} />);
}

void start();
