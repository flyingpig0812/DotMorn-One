import {bindPlatform} from './domains.ts';
import {tauriApi} from './tauri.ts';

export const platform=bindPlatform(tauriApi());
