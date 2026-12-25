import appManifest from '../../package.json';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { app, safeStorage, shell } from 'electron';
import { binary, legacyBinary, manage, locations } from './clients.ts';
import { clients, type Request, type State, type Log } from '../shared/mcp.ts';
import { directory, checked, policy, read, write, policyFile, exclusive, projects, hash } from './common.ts';

const source = () => path.join(__dirname, 'DotMornOne.Mcp.exe');
async function install(profile: string) {
  await installAt(profile, binary(profile));
  const legacy = legacyBinary(profile);
  if ((await fs.lstat(legacy).catch(() => null))?.isFile()) await installAt(profile, legacy);
}
async function installAt(profile: string, dest: string) {
  const data = await fs.readFile(source());
  const digest = hash(data);
  if (
    await fs.readFile(dest).then(
      (b) => hash(b) === digest,
      () => false,
    )
  )
    return;
  const tmp = dest + '.' + randomUUID();
  await fs.writeFile(tmp, data, { flag: 'wx', mode: 0o700 });
  try {
    await fs.copyFile(
      path.join(__dirname, 'Node-LICENSE.txt'),
      path.join(directory(profile), 'Node-LICENSE.txt'),
    );
    await fs.rename(tmp, dest);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
export async function prepareMcp(profile: string) {
  if ((await policy(profile)).enabled) await exclusive(profile, () => install(profile));
}
async function selfTest(profile: string) {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const test = new Client({ name: 'DotMorn One self-test', version: appManifest.version });
  const transport = new StdioClientTransport({ command: binary(profile), args: ['--stdio'], stderr: 'ignore' });
  try {
    await test.connect(transport, { timeout: 8000 });
    const list = await test.listTools(undefined, { timeout: 8000 });
    return '服务可用，已授权 ' + list.tools.length + ' 个工具';
  } finally {
    await test.close();
  }
}
export async function manager(req: Request, root: string): Promise<State> {
  const profile = app.getPath('userData'),
    dir = directory(profile);
  if (req.op === 'projects')
    return { policy: await policy(profile), projects: root ? await projects(profile, root) : [] };
  if (req.op === 'save') {
    const p = checked(req.policy);
    await exclusive(profile, async () => {
      if (p.enabled) {
        if (!root || p.root !== root || !p.rights.length) throw Error('请明确授权当前笔记库和权限');
        const relative = path.relative(root, profile);
        if (!relative || (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)))
          throw Error('请选择不包含程序配置的笔记库');
        if (p.allow.some((a) => p.deny.some((d) => a === d))) throw Error('同一目录不能同时允许和排除');
        await install(profile);
      }
      await write(policyFile(profile), p);
    });
  }
  const p = await policy(profile);
  const state: State = { policy: p };
  if (req.op === 'test') {
    if (!p.enabled) throw Error('请先启用服务');
    await exclusive(profile, () => install(profile));
    state.message = await selfTest(profile);
    return state;
  }
  if (req.op === 'status' || req.op === 'save') {
    state.ready = await fs.stat(binary(profile)).then(
      (st) => st.isFile(),
      () => false,
    );
    state.sessions = [];
    for (const file of await fs.readdir(dir).catch(() => [] as string[])) {
      if (!/^session-\d+\.json$/.test(file)) continue;
      const info = await read<{ time: number; client: string } | null>(path.join(dir, file), null);
      if (info && Date.now() - info.time < 20000 && info.client !== 'DotMorn One self-test')
        state.sessions.push(info.client);
    }
    state.logs = await read<Log[]>(path.join(dir, 'audit.json'), []);
    return state;
  }
  // 隔离配置启动的自动化实例不得接触真实 AI 客户端。
  const isolated = app.commandLine.hasSwitch('user-data-dir');
  const paths = {
    profile,
    home: isolated ? path.join(profile, 'test-home') : app.getPath('home'),
    appData: isolated ? path.join(profile, 'test-appdata') : app.getPath('appData'),
    codex: isolated ? undefined : process.env.CODEX_HOME,
    search: isolated ? [] : process.env.PATH?.split(path.delimiter),
  };
  if (req.op === 'folder') {
    if (!clients.includes(req.client)) throw Error('无效客户端');
    const error = await shell.openPath(path.dirname(locations(paths)[req.client]));
    if (error) throw Error('配置目录尚不存在');
    return state;
  }
  if (req.op === 'detect') {
    state.reports = await Promise.all(clients.map((c) => manage(paths, safeStorage, c)));
    return state;
  }
  if (req.op !== 'preview' && req.op !== 'apply') throw Error('未知操作');
  if (
    !['install', 'restore', 'remove'].includes(req.action) ||
    !Array.isArray(req.names) ||
    req.names.length > clients.length ||
    new Set(req.names).size !== req.names.length
  )
    throw Error('操作参数无效');
  if (req.action === 'install' && !p.enabled) throw Error('请先启用服务');
  if (req.op === 'apply' && !safeStorage.isEncryptionAvailable()) throw Error('系统加密不可用，未修改客户端');
  return exclusive(profile, async () => {
    if (req.action === 'install' && req.op === 'apply' && !(await policy(profile)).enabled)
      throw Error('服务已禁用');
    const reports = [];
    for (const [i, c] of req.names.entries()) {
      if (req.op === 'apply' && !req.tokens?.[i]) continue;
      reports.push(
        await manage(paths, safeStorage, c, req.action, req.op === 'apply' ? req.tokens?.[i] : undefined),
      );
    }
    return { ...state, reports };
  });
}
