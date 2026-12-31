import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { parse as toml } from 'smol-toml';
import { parse, modify, applyEdits, type ParseError, visit } from 'jsonc-parser';
import { clients, type Client, type Action, type Report } from '../../../src/shared/mcp.ts';
import { hash, read, write, directory } from './common.ts';

type Paths = { home: string; appData: string; profile: string; codex?: string; search?: string[] };
type Secrets = { encryptString: (s: string) => Buffer; decryptString: (b: Buffer) => string };
type Backup = { before: string; after: string; file: string };
export function locations({ home, appData, codex }: Paths): Record<Client, string> {
  return {
    Codex: path.join(codex || path.join(home, '.codex'), 'config.toml'),
    'Claude Code': path.join(home, '.claude.json'),
    Cursor: path.join(home, '.cursor', 'mcp.json'),
    'VS Code': path.join(appData, 'Code', 'User', 'mcp.json'),
    'Claude Desktop': path.join(appData, 'Claude', 'claude_desktop_config.json'),
    'Qoder CN': path.join(home, '.qoder-cn', 'settings.json'),
    'Qoder CN IDE': path.join(home, '.qoder-cn', 'mcp.json'),
    'Gemini CLI': path.join(home, '.gemini', 'settings.json'),
  };
}
// 只检查默认安装位置与 PATH 中的文件名，不启动客户端或读取命令输出。
async function installed(paths: Paths, name: Client) {
  const names: Record<Client, string[]> = {
    Codex: ['codex', 'codex.exe', 'codex.cmd'],
    'Claude Code': ['claude', 'claude.exe', 'claude.cmd'],
    'Claude Desktop': ['Claude.exe'],
    Cursor: ['Cursor.exe', 'cursor.cmd'],
    'VS Code': ['Code.exe', 'code.cmd'],
    'Qoder CN': ['Qoder CN Launcher.exe', 'qoder-cn'],
    'Qoder CN IDE': ['Qoder CN IDE.exe', 'qoder-cn-ide'],
    'Gemini CLI': ['gemini', 'gemini.cmd', 'gemini.exe'],
  };
  const folders = [
    ...(paths.search ?? []),
    path.join(paths.home, '.local', 'bin'),
    path.join(paths.appData, 'npm'),
  ];
  const local = path.join(paths.home, 'AppData', 'Local');
  folders.push(
    path.join(local, 'Programs', 'cursor'),
    path.join(local, 'Programs', 'Microsoft VS Code'),
    path.join(local, 'AnthropicClaude'),
  );
  for (const dir of folders.filter((d) => path.isAbsolute(d) && !d.startsWith('\\\\'))) {
    for (const file of names[name])
      if (
        await fs.stat(path.join(dir, file)).then(
          (s) => s.isFile(),
          () => false,
        )
      )
        return true;
  }
  return false;
}
export const legacyBinary = (profile: string) => path.join(directory(profile), 'DotTask.Mcp.exe');
export const binary = (profile: string) => path.join(directory(profile), 'DotMornOne.Mcp.exe');
const group = (name: Client) =>
  name === 'Codex' ? 'mcp_servers' : name === 'VS Code' ? 'servers' : 'mcpServers';
function decode(name: Client, s: string) {
  if (name === 'Codex') return toml(s);
  if (!s.trim()) return {};
  const errors: ParseError[] = [];
  const value = parse(s, errors, {
    allowTrailingComma: name === 'VS Code',
    disallowComments: name !== 'VS Code',
  });
  const seen: Set<string>[] = [];
  visit(s, {
    onObjectBegin: () => {
      seen.push(new Set());
    },
    onObjectEnd: () => {
      seen.pop();
    },
    onObjectProperty: (k) => {
      const keys = seen.at(-1);
      if (keys?.has(k)) throw Error('存在重复配置键');
      keys?.add(k);
    },
  });
  if (errors.length || !value || Array.isArray(value) || typeof value !== 'object') throw Error('配置格式错误');
  return value;
}
async function source(file: string) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16 * 1024 * 1024) throw Error('文件不可操作');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await fs.readFile(file));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}
export function entry(name: Client, profile: string) {
  const val = {
    ...(name === 'VS Code' || name === 'Claude Code' ? { type: 'stdio' } : {}),
    command: binary(profile),
    args: ['--stdio'],
  };
  const snippet =
    name === 'Codex'
      ? '[mcp_servers.dotmorn-one]\ncommand = ' + JSON.stringify(val.command) + '\nargs = ["--stdio"]\n'
      : JSON.stringify({ [group(name)]: { 'dotmorn-one': val } }, null, 2);
  return { val, snippet };
}
export function patch(name: Client, profile: string, raw: string, remove = false) {
  const { val, snippet } = entry(name, profile);
  const bom = raw.startsWith('\ufeff') ? '\ufeff' : '',
    s = raw.slice(bom.length);
  const key = group(name),
    data = decode(name, s),
    block = data[key];
  if (block !== undefined && (!block || typeof block !== 'object' || Array.isArray(block)))
    throw Error('配置节点不是对象');
  if (block?.dottask !== undefined && block['dotmorn-one'] !== undefined) throw Error('新旧节点同时存在，请手动检查');
  const id = block?.dottask !== undefined ? 'dottask' : 'dotmorn-one';
  const expected = id === 'dottask' ? { ...val, command: legacyBinary(profile) } : val;
  const old = block?.[id],
    configured = !!old && isDeepStrictEqual(old, expected, { skipPrototype: true });
  if (old !== undefined && !configured) throw Error('同名冲突，请手动检查');
  if (configured !== remove) return { next: raw, configured };
  const eol = s.includes('\r\n') ? '\r\n' : '\n';
  let result: string;
  if (name === 'Codex') {
    if (remove) {
      const section =
        /^\[mcp_servers\.(?:dottask|dotmorn-one)\][ \t]*\r?\ncommand = [^\r\n]+\r?\nargs = \["--stdio"\][ \t]*(?:\r?\n|$)/m;
      if (!section.test(s)) throw Error('已手动修改，停止移除');
      result = s.replace(section, '');
    } else result = s + (s && !s.endsWith('\n') ? eol : '') + snippet.replaceAll('\n', eol);
  } else {
    const base = s.trim() ? s : '{}';
    result = applyEdits(
      base,
      modify(base, [key, id], remove ? undefined : val, {
        formattingOptions: { insertSpaces: true, tabSize: 2, eol },
      }),
    );
  }
  if (!data[key]) data[key] = {};
  if (remove) delete data[key][id];
  else data[key][id] = val;
  const after = decode(name, result);
  if (remove && name === 'Codex' && !after[key] && !Object.keys(data[key]).length) delete data[key];
  if (!isDeepStrictEqual(data, after, { skipPrototype: true })) throw Error('其他配置可能受影响，停止写入');
  return { next: bom + result, configured };
}
export async function manage(
  paths: Paths,
  secret: Secrets,
  name: Client,
  action?: Action,
  confirmed?: string,
): Promise<Report> {
  if (!clients.includes(name)) throw Error('未知客户端');
  const file = locations(paths)[name],
    profile = paths.profile;
  const backup = path.join(directory(profile), 'backup-' + clients.indexOf(name) + '.json');
  const last = await read<Backup | null>(backup, null);
  const row: Report = { name, file, snippet: entry(name, profile).snippet, status: '未检测到', backup: !!last };
  try {
    const original = await source(file),
      raw = original ?? '';
    const stamp = (s: string | null) => hash(JSON.stringify([file, s]));
    const dir = path.dirname(file);
    const found =
      original !== null ||
      (name !== 'Claude Code' &&
        (await fs.stat(dir).then(
          (s) => s.isDirectory(),
          () => false,
        ))) ||
      (await installed(paths, name));
    let next: string | null;
    if (action === 'restore') {
      if (!last || last.file !== file || last.after !== stamp(original))
        throw Error('备份不匹配或原文件另有修改');
      next = JSON.parse(secret.decryptString(Buffer.from(last.before, 'base64')));
    } else {
      const result = patch(name, profile, raw, action === 'remove');
      row.status = result.configured ? '已配置' : found ? '未配置' : '未检测到';
      if (!action) return row;
      next = result.next;
      if (raw === next) return { ...row, status: '无需变更' };
    }
    const token = hash(JSON.stringify([action, stamp(original), stamp(next)]));
    if (!confirmed)
      return {
        ...row,
        token,
        status:
          action === 'restore'
            ? '将恢复上次备份'
            : action === 'remove'
              ? '将移除 DotTask'
              : original === null
                ? '将创建配置文件'
                : '将添加 DotTask',
      };
    if (confirmed !== token) throw Error('预览已过期');
    await fs.mkdir(dir, { recursive: true });
    if ((await fs.lstat(dir)).isSymbolicLink()) throw Error('配置目录为链接');
    const tmp = file + '.' + randomUUID() + '.tmp';
    const snapshot = {
      before: secret.encryptString(JSON.stringify(original)).toString('base64'),
      after: stamp(next),
      file,
    };
    if (next !== null) await fs.writeFile(tmp, next, { mode: 0o600, flag: 'wx' });
    try {
      if ((await source(file)) !== original) throw Error('配置已变化');
      await write(backup, snapshot);
      if ((await source(file)) !== original) throw Error('配置已变化');
      if (next === null) await fs.unlink(file);
      else if (original === null) {
        // 独占创建后先解除临时链接，单链接文件校验才能区分正常新建和外部硬链接。
        await fs.link(tmp, file);
        await fs.unlink(tmp);
      }
      else await fs.rename(tmp, file);
      if ((await source(file)) !== next) throw Error('落盘校验失败');
    } finally {
      await fs.rm(tmp, { force: true });
    }
    return { ...row, status: '等待重载', backup: true };
  } catch (e) {
    const message = (e as Error).message;
    return {
      ...row,
      status: /^(同名冲突|预览已过期|配置已变化|备份不匹配|已手动修改|无需变更)/.test(message)
        ? message
        : '配置异常，请检查格式和权限',
    };
  }
}
