import {bindPlatform} from './domains.ts';
import {electronApi} from './electron.ts';
import {isTauri} from '@tauri-apps/api/core';
import {tauriApi} from './tauri.ts';

export const platform=bindPlatform(isTauri()?tauriApi():electronApi());
