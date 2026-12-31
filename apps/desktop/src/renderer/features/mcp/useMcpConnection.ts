import { useCallback, useEffect, useRef, useState } from 'react';
import type { State } from '../../../shared/mcp.ts';
import { request } from './mcpClient.ts';
import { useMcpClients } from './useMcpClients.ts';

export function useMcpConnection() {
  const [state, setState] = useState<State>();
  const [message, show] = useState(''),
    [busy, working] = useState(false);
  const [filter, search] = useState(''),
    [result, status] = useState('');
  const [tab, page] = useState(0),
    [reset, bump] = useState(0);
  const epoch = useRef(0),
    running = useRef(false);
  const clients = useMcpClients(state?.sessions);
  const act = useCallback(async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    working(true);
    show('');
    try {
      await fn();
    } catch (e) {
      show((e instanceof Error ? e.message : String(e)).replace(/^.*?Error: /, ''));
    } finally {
      running.current = false;
      working(false);
    }
  }, []);
  function set(next: State) {
    epoch.current++;
    setState(next);
  }
  const sync = useCallback(async () => {
    const ticket = ++epoch.current;
    try {
      const next = await request({ op: 'status' });
      if (ticket === epoch.current) setState(next);
    } catch {
      if (ticket === epoch.current) show('无法读取服务状态');
    }
  }, []);
  useEffect(() => {
    void sync();
    const timer = setInterval(() => {
      if (!running.current) void sync();
    }, 5000);
    return () => {
      epoch.current++;
      clearInterval(timer);
    };
  }, [sync]);
  useEffect(() => {
    if (tab === 0) void act(clients.detect);
  }, [tab, act, clients.detect]);
  return {
    state,
    busy,
    act,
    show,
    bump,
    set,
    sync,
    tab,
    page,
    message,
    ...clients,
    reset,
    filter,
    search,
    result,
    status,
  };
}
export type McpConnectionModel = ReturnType<typeof useMcpConnection>;
