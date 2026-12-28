import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { grants, presets } from '../src/shared/mcp.ts';
const temp = await fs.mkdtemp(path.join(tmpdir(), 'dotmorn-one-mcp-test-')),
  profile=path.join(temp,'profile'),
  root = path.join(temp, '笔记 库'),
  dir = path.join(profile, 'MCP'),
  exe = path.join(dir, 'DotMornOne.Mcp.exe');
const sessions = [];
try {
  await fs.mkdir(profile);
  await fs.mkdir(root);
  await fs.mkdir(dir);
  await fs.copyFile(process.argv[2] || 'dist/desktop/DotMornOne.Mcp.exe', exe);
  await fs.chmod(exe,0o700);
  const settings = {
    root: await fs.realpath(root),
    enabled: true,
    allow: [],
    deny: ['私人'],
    rights: Object.keys(grants),
  };
  const save = async (p = {}) =>
    fs.writeFile(path.join(dir, 'policy.json'), JSON.stringify({ ...settings, ...p }));
  await save();
  const start = async () => {
    const c = new Client({ name: 'DotMorn One test', version: '1' });
    sessions.push(c);
    await c.connect(new StdioClientTransport({ command: exe, args: ['--stdio'], stderr: 'inherit' }));
    assert.equal(c.getServerVersion()?.version, JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
    return c;
  };
  const a = await start(),
    b = await start();
  const list = async () => (await a.listTools()).tools;
  assert.equal((await list()).length, 30);
  const called = new Set();
  async function call(name, args = {}, fail = false, client = a) {
    const res = await client.callTool({ name, arguments: args });
    const txt = res.content[0].text;
    assert.equal(!!res.isError, fail, name + ' ' + txt.slice(0, 180));
    if (!fail) {
      called.add(name);
      return JSON.parse(txt);
    }
  }
  const file = { path: '示例.md' };
  await call('folders_create', { path: '目标' });
  await call('folders_create', { path: '私人' }, true);
  await fs.mkdir(path.join(root, '私人'));
  await fs.writeFile(path.join(root, '私人', 'a.md'), '隐私文档');
  await call('notes_read', { path: '私人/a.md' }, true);
  await fs.mkdir(path.join(root,'node_modules'));
  await fs.writeFile(path.join(root,'node_modules','skip.md'),'excluded literal');
  await call('notes_read',{path:'node_modules/skip.md'},true);
  assert.equal((await call('notes_search',{query:'excluded literal'})).total,0);
  await call('notes_read', { path: '../a.md' }, true);
  await call('notes_create', { ...file, text: '---\nkind: memo\n---\n测试 #技术\n[[链接]]' });
  await call('notes_create', { ...file, text: '禁止覆盖' }, true);
  await call('notes_create', { path: '链接.md', text: '[[示例]]\n- [ ] 笔记待办' });
  assert.equal((await call('notes_properties', file)).properties.kind, 'memo');
  for (const k of ['notes_links', 'notes_backlinks']) assert.equal((await call(k, file)).total, 1);
  assert.equal((await call('notes_search', { query: '隐私' })).total, 0);
  for (const k of ['vault_info', 'tags_list', 'notes_list', 'folders_list']) await call(k);
  const original = await call('notes_read', file);
  await Promise.all([
    call('notes_append', { ...file, text: '并行一' }),
    call('notes_append', { ...file, text: '并行二' }, false, b),
  ]);
  const latest = await call('notes_read', file);
  assert.ok(latest.text.includes('并行一') && latest.text.includes('并行二'));
  await call('notes_update', { ...file, revision: original.revision, text: '旧版本' }, true);
  await fs.writeFile(
    path.join(dir, 'editing.json'),
    JSON.stringify({ pid: process.pid, root: settings.root, paths: [file.path] }),
  );
  await call('notes_append', { ...file, text: '冲突' }, true);
  await fs.unlink(path.join(dir, 'editing.json'));
  await call('notes_update', { ...file, revision: latest.revision, text: '已修改' });
  const rev = async (path) => ({ path, revision: (await call('notes_read', { path })).revision });
  await call('notes_rename', { ...(await rev(file.path)), name: '改名' });
  await call('notes_move', { ...(await rev('改名.md')), folder: '目标' });
  await call('notes_trash', await rev('目标/改名.md'));
  await call('daily_append', { text: '记录' });
  assert.ok((await call('daily_get')).text.includes('记录'));
  await call('projects_create', { name: '研发' });
  assert.ok((await call('projects_list')).items.some((p) => p.name === '研发'));
  await call('tasks_create', { text: '写测试', project: '研发', dueDate: '2020-01-01' });
  assert.equal((await call('tasks_today')).total, 1);
  assert.equal((await call('tasks_summary')).total, 2);
  assert.equal((await call('tasks_list', { source: 'note' })).total, 1);
  const anchor = async () => {
    const { path, revision, offset } = (await call('tasks_search', { query: '写测试' })).items[0];
    return { path, revision, offset };
  };
  await call('tasks_get', await anchor());
  await call('tasks_update', { ...(await anchor()), priority: 'high' });
  await call('tasks_complete', await anchor());
  const {run}=await import('../tests/reference/main/statistics/statistics-worker.ts');
  const today=new Date().toLocaleDateString('sv-SE');
  const count=async()=> (await run(profile,settings.root,{request:{today,start:today,end:today,project:'研发'},files:[],warning:false})).days[0]?.count??0;
  assert.equal(await count(),1);
  await call('tasks_reopen', await anchor());
  assert.equal(await count(),0);
  await call('tasks_delete', await anchor());
  assert.equal(called.size, 30);
  await save({ rights: presets.read });
  await call('tasks_create', { text: '不应创建' }, true);
  await save({ enabled: false });
  assert.equal((await list()).length, 0);
  await call('tasks_list', {}, true);
  assert.ok(!String(await fs.readFile(path.join(dir, 'audit.json'))).includes('并行一'));
  console.log('PASS 30 tools, 2 clients, history, conflict, revocation and audit');
} finally {
  await Promise.allSettled(sessions.map((c) => c.close()));
  await fs.rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
