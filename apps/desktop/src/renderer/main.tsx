import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import {boot,mobileOS} from '../platform/boot.ts';
import {selectProfile} from './local.ts';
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
  performance.mark('dotmorn:entry');
  const services=import('../platform/index.ts');
  if(boot){
    selectProfile(boot.profile?boot.profile+'.':'');
    applyTheme(boot.theme);
  }else{
    const {uiProfile}=await import('../platform/profiles.ts');
    selectProfile(await uiProfile());
  }
  if(mobileOS&&boot){
    document.documentElement.dataset.mobile=mobileOS;
    const {Mobile}=await import('../mobile/Mobile.tsx');
    createRoot(document.getElementById('root')!).render(<Mobile initialTheme={boot.theme}/>);
    return;
  }
  const [{App},{platform}]=await Promise.all([import('./App.tsx'),services]);
  performance.mark('dotmorn:workbench');
  const initialTheme=boot?.theme??await platform.shell.getTheme().catch(()=>'dark' as const);
  if(!boot)applyTheme(initialTheme);
  const root=createRoot(document.getElementById('root')!);
  let key=0;
  const render = () => root.render(<App key={key} initialTheme={initialTheme}/>);
  if (boot?.os === 'windows') flushSync(render);
  else render();
  window.addEventListener('library-closed',async()=>{
    const theme=await platform.shell.getTheme().catch(()=>initialTheme);
    root.render(<App key={++key} initialTheme={theme}/>);
  });
}

void start();
