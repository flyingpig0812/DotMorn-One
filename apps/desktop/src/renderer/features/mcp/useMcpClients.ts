import { useCallback, useEffect, useState } from 'react';
import type { Client, Action, Report, ToolDetection } from '../../../shared/mcp.ts';
import { liveClient, selectedClients } from './clientStatus.ts';
import { request } from './mcpClient.ts';

export function useMcpClients(sessions: string[] | undefined) {
  const [tools, setTools] = useState<ToolDetection[]>([]);
  const [rows, list] = useState<Report[]>([]);
  const [selected, pick] = useState<Client[]>([]);
  const [expanded, open] = useState<Client>();
  const [plan, preview] = useState<{ action: Action; rows: Report[] }>();
  const [pending, setPending] = useState<Client[]>([]);

  const detect = useCallback(async () => {
    const { reports = [], otherTools = [] } = await request({ op: 'detect' });
    setTools(otherTools);
    list(reports);
    pick((names) => selectedClients(reports, names));
    setPending((names) => names.filter((name) => reports.some((r) => r.name === name && r.status === '已配置')));
    preview(undefined);
  }, []);
  useEffect(() => {
    if (sessions?.length) setPending((names) => names.filter((name) => !liveClient(name, sessions)));
  }, [sessions]);
  function applied(action: Action, reports: Report[]) {
    preview(undefined);
    pick([]);
    if (action === 'install') {
      const changed = reports.filter((r) => r.status === '等待重载').map((r) => r.name);
      setPending((names) => [...new Set([...names, ...changed])]);
    }
  }
  return { rows, tools, selected, pick, expanded, open, plan, preview, detect, applied, pending };
}
