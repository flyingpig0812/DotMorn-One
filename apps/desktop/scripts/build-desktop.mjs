import { readFile, writeFile } from 'node:fs/promises';
import { Data } from 'resedit';
import { Resvg } from '@resvg/resvg-js';
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main/statistics/statistics-worker.ts', 'src/main/library-worker.ts', 'src/main/query-worker.ts', 'src/main/main.ts', 'src/preload/preload.ts', 'src/mcp/server.ts', 'src/preload/tray-preload.ts'],
  entryNames: '[name]',
  outdir: 'dist/desktop',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  define:{DOTTASK_UPDATE_PUBLIC_KEY:JSON.stringify((process.env.DOTTASK_UPDATE_PUBLIC_KEY||'').replaceAll('\\n','\n'))},
  platform: 'node',
  target: 'node24',
  alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
  external: ['electron'],
});
await writeFile('dist/desktop/update.ps1','\ufeff'+await readFile('scripts/windows/update.ps1','utf8'));
const logo = await readFile('public/dotmorn-one.svg');
const art = new Resvg(logo);
if (process.platform === 'win32') {
  const ico = new Data.IconFile();
  ico.icons = [16, 20, 24, 32, 40, 48, 64, 128, 256].map(size => {
    const png = new Resvg(logo, {fitTo:{mode:'width',value:size}}).render().asPng();
    return {data: Data.RawIconItem.from(png, size, size, 32)};
  });
  await writeFile('dist/desktop/dotmorn-one.ico', Buffer.from(ico.generate()));
}
await writeFile('dist/desktop/dotmorn-one.png', art.render().asPng());

if(process.platform==='win32')await (await import('./windows/mcp.mjs')).buildMcp();
