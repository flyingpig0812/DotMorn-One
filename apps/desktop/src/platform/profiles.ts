import {invoke,isTauri} from '@tauri-apps/api/core';
export const rustNotices=async()=>isTauri()?await invoke<string>('about_command',{request:{op:'notices',args:[]}}):'';
