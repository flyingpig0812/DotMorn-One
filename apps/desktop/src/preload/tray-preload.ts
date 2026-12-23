import {contextBridge,ipcRenderer} from 'electron';
import type {TrayModel,TrayCommand} from '../shared/tray.ts';
let latest:TrayModel|undefined;
let listen:((m:TrayModel)=>void)|undefined;
ipcRenderer.on('tray:model',(_,model:TrayModel)=>{latest=model;listen?.(model)});
contextBridge.exposeInMainWorld('trayMenu',{
  listen:(cb:(m:TrayModel)=>void)=>{listen=cb;if(latest)cb(latest)},
  choose:(cmd:TrayCommand|'dismiss')=>ipcRenderer.send('tray:choose',cmd),
  resize:(height:number)=>ipcRenderer.send('tray:size',height),
});
