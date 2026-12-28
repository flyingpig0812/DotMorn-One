import {createRoot} from 'react-dom/client';
import {boot,mobileOS} from '../platform/boot.ts';
import {selectProfile} from '../renderer/lib/local.ts';
import {applyTheme} from '../renderer/features/settings/theme.ts';
import '../renderer/styles/index.css';
import '../renderer/styles/themes/controls.css';
import '../renderer/styles/themes/lavender.css';

// Keep the desktop shell and its dependencies out of the phone packages.
async function start(){
  if(!mobileOS||!boot)throw Error('移动端平台初始化失败');
  document.documentElement.dataset.mobile=mobileOS;
  selectProfile(boot.profile?boot.profile+'.':'');
  applyTheme(boot.theme);
  const {Mobile}=await import('./Mobile.tsx');
  createRoot(document.getElementById('root')!).render(<Mobile initialTheme={boot.theme}/>);
}
void start();
