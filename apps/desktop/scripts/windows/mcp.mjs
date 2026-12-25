import { execFileSync } from 'node:child_process';
import { readFile, writeFile, copyFile, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
const { inject } = createRequire(import.meta.url)('postject');
export async function buildMcp() {
  const dir = await mkdtemp(path.join(tmpdir(), 'dotmorn-one-sea-'));
  const exe = path.resolve('dist/desktop/DotMornOne.Mcp.exe');
  try {
    const main = path.resolve('dist/desktop/server.cjs'),
      output = path.join(dir, 'server.blob'),
      config = path.join(dir, 'sea.json');
    await writeFile(config, JSON.stringify({ main, output, disableExperimentalSEAWarning: true }));
    execFileSync(process.execPath, ['--experimental-sea-config', config], { windowsHide: true });
    await copyFile(process.execPath, exe);
    await inject(exe, 'NODE_SEA_BLOB', await readFile(output), {
      sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
    });
    await copyFile('scripts/windows/node-license.txt', 'dist/desktop/Node-LICENSE.txt');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
