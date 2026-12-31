import type { Client, Report } from '../../../shared/mcp.ts';

// Client names in initialize are self-reported. Never infer a connection from a file or a substring.
const aliases: Partial<Record<Client, string[]>> = {
  Codex: ['codex_cli_rs', 'codex-cli', 'codex_desktop'],
  'Claude Code': ['claude-code'],
  'VS Code': ['vscode', 'visual studio code'],
  'Gemini CLI': ['gemini-cli'],
  'Qoder CN': ['qoder-cn'],
  'Qoder CN IDE': ['qoder-cn-ide'],
};

export function liveClient(name: Client, sessions: string[]) {
  const known = [name.toLowerCase(), ...(aliases[name] ?? [])];
  return sessions.some((id) => known.includes(id.trim().toLowerCase()));
}

export const configured = (r: Report) => ['已配置', '已配置 · 已停用'].includes(r.status);
export const eligible = (r: Report) => r.status === '未配置';
export function selectedClients(rows: Report[], names: Client[]) {
  return rows.filter((r) => eligible(r) && names.includes(r.name)).map((r) => r.name);
}

export function clientState(r: Report, sessions: string[], pending: Client[]) {
  const connected = liveClient(r.name, sessions);
  const waiting = r.status === '已配置' && pending.includes(r.name) && !connected;
  const action = configured(r)
    ? 'check'
    : r.status === '检测到旧版配置'
      ? 'migrate'
      : eligible(r) || r.status === '未检测到'
        ? 'install'
        : 'details';
  return { connected, waiting, action };
}
