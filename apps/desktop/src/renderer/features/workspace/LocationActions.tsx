import { uiLabel } from '../../../i18n/index.ts';
export function LocationActions({ path }: { path: string }) {
  return (
    <>
      {(
        [
          ['locate', '在文件树中定位'],
          ['relative', '复制相对路径'],
          ['reveal', '在资源管理器中显示'],
        ] as const
      ).map(([tool, label]) => (
        <button
          role="menuitem"
          key={tool}
          onClick={() => window.dispatchEvent(new CustomEvent('dt-location', { detail: { path, tool } }))}
        >
          {uiLabel(label)}
        </button>
      ))}
    </>
  );
}
