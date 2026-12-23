import { readFile, writeFile } from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main/main.ts', 'src/preload/preload.ts', 'src/mcp/server.ts', 'src/preload/tray-preload.ts'],
  entryNames: '[name]',
  outdir: 'dist/desktop',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node24',
  alias: { 'jsonc-parser': 'jsonc-parser/lib/esm/main.js' },
  external: ['electron'],
});
const art = new Resvg(await readFile('public/dottask.svg'));
await writeFile('dist/desktop/dottask.png', art.render().asPng());

if(process.platform==='win32')await (await import('./windows/mcp.mjs')).buildMcp();
