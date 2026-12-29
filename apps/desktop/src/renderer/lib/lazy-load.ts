import { tr } from '../../i18n/index.ts';
import { lazy, type ComponentType } from 'react';
export function loadFeature<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    for (;;) {
      try {
        return await load();
      } catch {
        await new Promise<void>((resolve) => {
          const bar = document.createElement('aside');
          bar.className = 'dt-retry';
          bar.setAttribute('role', 'alert');
          bar.append('功能组件加载失败。请检查程序目录是否完整。 ');
          const retry = document.createElement('button');
          retry.className = 'button';
          retry.textContent = tr('common.retry');
          retry.onclick = () => {
            bar.remove();
            resolve();
          };
          bar.append(retry);
          document.body.append(bar);
        });
      }
    }
  });
}
