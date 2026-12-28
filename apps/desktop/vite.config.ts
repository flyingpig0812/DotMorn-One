import { defineConfig, type Plugin } from 'vite';
// 仅在本地验证时输出模块归属和压缩后的实际字节统计，不写入发行目录。
function attribution(): Plugin {
  return {
    name: 'dotmorn-one-module-review',
    async generateBundle(_, bundle) {
      if (!process.env.DOTMORN_ONE_SIZE_REPORT) return;
      const { writeFile } = await import('node:fs/promises'),
        { gzipSync } = await import('node:zlib');
      const rows = Object.values(bundle).flatMap((item) =>
        item.type === 'chunk'
          ? [
              {
                name: item.fileName,
                entry: item.isEntry,
                size: Buffer.byteLength(item.code),
                gzip: gzipSync(item.code).length,
                imports: item.imports,
                modules: Object.entries(item.modules)
                  .map(([file, d]) => ({
                    file: file.replaceAll('\\', '/').split('/node_modules/').at(-1)!.split('/src/').at(-1),
                    size: d.renderedLength,
                  }))
                  .sort((a, b) => b.size - a.size)
                  .slice(0, 15),
              },
            ]
          : [],
      );
      await writeFile('release/verification-0.36.0/modules.json', JSON.stringify(rows, null, 2));
    },
  };
}
// Tauri always needs the desktop shell and platform adapter together. Fetch
// their static imports with the entry. Keep editors, PDF and other on-demand
// pages lazy, and retain the separate Electron tray and mobile entry points.
function preloadWorkbench(): Plugin {
  let native = false;
  return {
    name: 'dotmorn-native-preload',
    apply: 'build',
    configResolved(config) {
      native = config.mode !== 'mobile' && config.build.outDir.endsWith('dist-tauri');
    },
    transformIndexHtml(html, {bundle}) {
      if (!native || !bundle) return;
      const visited = new Set<string>();
      const styles = new Set<string>();
      function visit(file: string) {
        const chunk = bundle?.[file];
        if (!chunk || chunk.type !== 'chunk' || visited.has(file) || chunk.isEntry) return;
        visited.add(file);
        chunk.imports.forEach(visit);
        // Vite normally starts fetching the stylesheet for a dynamic import
        // when its caller executes. The desktop workbench is always required.
        chunk.viteMetadata?.importedCss.forEach(css => styles.add(css));
      }
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk' &&
            chunk.moduleIds.some(id => /\/src\/(renderer\/App\.tsx|platform\/index\.ts)$/.test(id))) {
          visit(chunk.fileName);
        }
      }
      const missing = (file: string) => !html.includes('/' + file + '"');
      return [
        ...[...visited].filter(missing).map(file => ({
          tag: 'link',
          attrs: {rel: 'modulepreload', crossorigin: '', href: '/' + file},
          injectTo: 'head' as const,
        })),
        ...[...styles].filter(missing).map(file => ({
          tag: 'link',
          attrs: {rel: 'stylesheet', crossorigin: '', href: '/' + file},
          injectTo: 'head' as const,
        })),
      ];
    },
  };
}

function phoneEntry():Plugin {
  return {
    name:'dotmorn-mobile-entry',
    apply:(_config,env)=>env.mode==='mobile',
    transformIndexHtml:{
      order:'pre',
      handler:html=>html.replace('/src/renderer/main.tsx','/src/mobile/main.tsx'),
    },
  };
}

export default defineConfig({
  plugins: [phoneEntry(),preloadWorkbench(),attribution()],
  build: {
    assetsInlineLimit: file=>/\.(woff2?|ttf)$/i.test(file)?false:undefined,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules/')) return;
          if (/node_modules\/(@codemirror|@lezer|codemirror|style-mod|crelt|w3c-keyname)\//.test(id))
            return 'editor';
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/node_modules\/yaml\//.test(id)) return 'yaml';
          if (
            /node_modules\/(unified|remark-parse|remark-gfm|micromark[^/]*|mdast-util[^/]*|unist-util[^/]*)\//.test(
              id,
            )
          )
            return 'markdown';
        },
      },
    },
  },
});
