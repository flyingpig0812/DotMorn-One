import assert from 'node:assert/strict';
import test from 'node:test';
import type { Report } from '../src/shared/mcp.ts';
import {
  clientState,
  configured,
  liveClient,
  selectedClients,
} from '../src/renderer/features/mcp/clientStatus.ts';

const row = (name: Report['name'], status: string): Report => ({
  name,
  status,
  file: '',
  snippet: '',
  backup: false,
});

test('Only unconfigured detected clients survive a batch refresh', () => {
  const reports = [
    row('Codex', '已配置'),
    row('Claude Code', '未配置'),
    row('Cursor', '未检测到'),
    row('VS Code', '检测到旧版配置'),
    row('Claude Desktop', '已配置 · 已停用'),
    row('Gemini CLI', '同名冲突，请手动检查'),
  ];
  assert.deepEqual(
    selectedClients(
      reports,
      reports.map((r) => r.name),
    ),
    ['Claude Code'],
  );
  assert.equal(reports.filter(configured).length, 2);
  assert.equal(clientState(reports[3], [], []).action, 'migrate');
  assert.equal(clientState(reports[5], [], []).action, 'details');
});
test('Configuration, reported session and waiting for reload are independent', () => {
  const codex = row('Codex', '已配置');
  assert.deepEqual(clientState(codex, [], ['Codex']), { action: 'check', connected: false, waiting: true });
  assert.deepEqual(clientState(codex, ['codex_cli_rs'], ['Codex']), {
    action: 'check',
    connected: true,
    waiting: false,
  });
  assert.equal(liveClient('Qoder CN', ['Qoder', 'Qoder CN IDE']), false);
  assert.equal(liveClient('Codex', ['pseudoCodex', 'DotMorn One self-test']), false);
  assert.equal(liveClient('Claude Code', ['Claude Desktop']), false);
});
