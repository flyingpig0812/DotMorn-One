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
export default defineConfig({
  plugins: [attribution()],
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
