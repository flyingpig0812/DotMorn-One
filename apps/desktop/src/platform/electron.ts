import type {DesktopApi} from '../shared/contracts.ts';

// The preload owns context isolation. The renderer only receives bound operations.
export function electronApi(): DesktopApi {
  if (!window.desktop) throw new Error('桌面服务未连接');
  return window.desktop;
}
