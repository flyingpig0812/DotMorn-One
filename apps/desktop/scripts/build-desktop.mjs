import { readFile, writeFile } from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main/library-worker.ts', 'src/main/query-worker.ts', 'src/main/main.ts', 'src/preload/preload.ts', 'src/mcp/server.ts', 'src/preload/tray-preload.ts'],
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
const art = new Resvg(await readFile('public/dottask.svg'));
await writeFile('dist/desktop/dottask.png', art.render().asPng());

if(process.platform==='win32')await (await import('./windows/mcp.mjs')).buildMcp();
