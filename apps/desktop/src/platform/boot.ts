import {isTauri} from '@tauri-apps/api/core';
import type {Theme} from '../shared/theme.ts';

type Boot = {theme:Theme;profile:string;os:string;testLocale?:string|null};
export const boot=isTauri()?(window as Window & {__DOTMORN_BOOT__?:Readonly<Boot>}).__DOTMORN_BOOT__:undefined;
export const mobileOS=boot?.os==='ios'||boot?.os==='android'?boot.os:undefined;
