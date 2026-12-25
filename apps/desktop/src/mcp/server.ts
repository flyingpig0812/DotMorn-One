import appManifest from '../../package.json';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isSea } from 'node:sea';
import { exclusive, directory, policy, Problem, read, write } from './common.ts';
import { tools, run, type Tool } from './tools.ts';
import type { Log } from '../shared/mcp.ts';

async function start() {
  const dir = path.dirname(isSea() ? process.execPath : __filename);
  const profile = path.dirname(dir);
  if (!process.argv.includes('--stdio') || path.basename(dir) !== 'MCP')
    throw Error('请通过 DotMorn One 设置启动服务');
  const server = new Server({ name: 'dotmorn-one', version: appManifest.version }, { capabilities: { tools: {} } });
  const client = () => (server.getClientVersion()?.name ?? 'MCP').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 50);
  const session = path.join(dir, 'session-' + process.pid + '.json');
  const beat = () => write(session, { client: client(), time: Date.now() }).catch(() => {});
  let timer: NodeJS.Timeout | undefined;
  server.oninitialized = () => {
    void beat();
    timer = setInterval(beat, 8000);
    timer.unref();
  };
  server.onclose = () => {
    clearInterval(timer);
    void fs.rm(session, { force: true });
  };
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const p = await policy(profile);
    return {
      tools: Object.entries(tools)
        .filter(([, t]) => p.enabled && p.rights.includes(t.right))
        .map(([name, t]) => ({
          name,
          description: t.description,
          inputSchema: z.toJSONSchema(t.input, { target: 'draft-7' }) as { type: 'object' },
          annotations: {
            readOnlyHint: ['notes', 'tasks'].includes(t.right),
            destructiveHint: ['edit', 'move', 'trash', 'modify', 'remove'].includes(t.right),
            openWorldHint: false,
          },
        })),
    };
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const start = Date.now();
    return exclusive(profile, async () => {
      const file = path.join(directory(profile), 'audit.json');
      const name = params.name as Tool;
      if (!Object.hasOwn(tools, name)) throw Error('未知工具');
      let text: string,
        result = '成功';
      try {
        const p = await policy(profile);
        text = JSON.stringify(await run(profile, p, name, params.arguments ?? {}));
      } catch (e) {
        text =
          e instanceof Problem ? e.message : '操作失败，请检查目录权限、文件名、文件大小、任务格式或同名冲突。';
        result = text.startsWith('拒绝') ? '拒绝' : text.startsWith('冲突') ? '冲突' : '失败';
      }
      const target = params.arguments?.path;
      const row: Log = {
        client: client(),
        tool: name,
        time: new Date().toISOString(),
        result,
        ms: Date.now() - start,
        target: result === '成功' && typeof target === 'string' ? target.slice(0, 200) : undefined,
      };
      try {
        await write(file, [row, ...(await read<Log[]>(file, [])).slice(0, 499)]);
      } catch {
        console.error('审计记录写入失败');
      }
      return { content: [{ type: 'text' as const, text }], isError: result !== '成功' };
    });
  });
  await server.connect(new StdioServerTransport());
}
start().catch(() => {
  console.error('DotMorn One MCP 启动失败');
  process.exitCode = 1;
});
