import {contextBridge,ipcRenderer} from 'electron';
import {createDesktopApi} from '../platform/transport.ts';

contextBridge.exposeInMainWorld('desktop',createDesktopApi(ipcRenderer,process.platform==='win32'));
