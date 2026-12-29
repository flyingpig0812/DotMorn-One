import { initLanguage } from '../i18n/index.ts';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import { boot, mobileOS } from '../platform/boot.ts';
import { selectProfile } from './lib/local.ts';
import { applyTheme } from './features/settings/theme.ts';
import './styles/index.css';
import './styles/themes/controls.css';
import './styles/themes/lavender.css';

async function start() {
  performance.mark('dotmorn:entry');
  const services = import('../platform/index.ts');
  if (boot) {
    selectProfile(boot.profile ? boot.profile + '.' : '');
    applyTheme(boot.theme);
  } else {
    selectProfile('');
  }
  if (mobileOS && boot) {
    document.documentElement.dataset.mobile = mobileOS;
    const { Mobile } = await import('../mobile/Mobile.tsx');
    createRoot(document.getElementById('root')!).render(<Mobile initialTheme={boot.theme} />);
    return;
  }
  const [{ App }, { platform }] = await Promise.all([import('./App.tsx'), services, initLanguage()]);
  // Let the editor and attachment manager handle file drops first. Elsewhere
  // a dropped file must not navigate the webview away from an open draft.
  const preventFileNavigation = (event: DragEvent) => {
    if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (event.type === 'dragover') event.dataTransfer.dropEffect = 'none';
  };
  window.addEventListener('dragover', preventFileNavigation);
  window.addEventListener('drop', preventFileNavigation);
  performance.mark('dotmorn:workbench');
  const initialTheme = boot?.theme ?? (await platform.shell.getTheme().catch(() => 'dark' as const));
  if (!boot) applyTheme(initialTheme);
  const root = createRoot(document.getElementById('root')!);
  let key = 0;
  const render = () => root.render(<App key={key} initialTheme={initialTheme} />);
  if (boot?.os === 'windows') flushSync(render);
  else render();
  window.addEventListener('library-closed', async () => {
    const theme = await platform.shell.getTheme().catch(() => initialTheme);
    root.render(<App key={++key} initialTheme={theme} />);
  });
}

void start();
