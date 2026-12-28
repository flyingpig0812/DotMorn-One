import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { clients } from '../src/shared/mcp.ts';
import { manage, locations, patch } from './reference/mcp/clients.ts';
import { directory } from './reference/mcp/common.ts';
const mock = { encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() };
for (const name of clients)
  test('配置、重复、撤销、过期预览与无损保护 ' + name, async (t) => {
    const profile = await fs.mkdtemp(path.join(tmpdir(), 'DotMorn One 配置 '));
    t.after(() => fs.rm(profile, { recursive: true, force: true }));
    const paths = { profile, home: profile, appData: profile },
      file = locations(paths)[name];
    await fs.mkdir(directory(profile));
    await fs.mkdir(path.dirname(file), { recursive: true });
    const original =
      name === 'Codex'
        ? '# 保留注释\nmodel = "example"\n[mcp_servers.existing]\ncommand = "test"\n'
        : name === 'VS Code'
          ? '{\n // 保留注释\n "servers":{"existing":{"command":"test"}},\n}'
          : '{"other": true,"mcpServers":{"existing":{"command":"test"}}}';
    const legacy = patch(name, profile, original).next.replace('dotmorn-one', 'dottask').replace('DotMornOne.Mcp.exe', 'DotTask.Mcp.exe');
    assert.deepEqual(patch(name, profile, legacy), { configured: true, next: legacy });
    assert.ok(!patch(name, profile, legacy, true).next.includes('DotTask.Mcp.exe'));
    assert.throws(() => patch(name, profile, legacy.replace('DotTask.Mcp.exe', 'custom.exe')), /同名冲突/);
    await fs.writeFile(file, original);
    const op = (action: 'install' | 'restore' | 'remove', token?: string) =>
      manage(paths, mock, name, action, token);
    const plan = await op('install');
    assert.ok(plan.token, plan.status);
    await fs.appendFile(file, '\n');
    assert.equal((await op('install', plan.token)).status, '预览已过期');
    const apply = async (action: 'install' | 'restore' | 'remove') => {
      const r = await op(action);
      assert.ok(r.token, r.status);
      assert.equal((await op(action, r.token)).status, '等待重载');
    };
    await apply('install');
    const after = await fs.readFile(file, 'utf8');
    assert.ok(after.includes('existing') && after.includes('DotMornOne.Mcp.exe'));
    if (original.includes('保留注释')) assert.ok(after.includes('保留注释'));
    assert.equal((await op('install')).status, '无需变更');
    assert.throws(() => patch(name, profile, after.replace('DotMornOne.Mcp.exe', 'third.exe')));
    await apply('restore');
    assert.equal(await fs.readFile(file, 'utf8'), original + '\n');
    await apply('install');
    await apply('remove');
    assert.ok(!(await fs.readFile(file, 'utf8')).includes('DotMornOne.Mcp.exe'));
    await fs.unlink(file);
    await apply('install');
    await apply('restore');
    await assert.rejects(fs.stat(file), { code: 'ENOENT' });
    await fs.writeFile(file, '{broken');
    assert.equal((await op('install')).token, undefined);
    assert.equal(await fs.readFile(file, 'utf8'), '{broken');
  });
