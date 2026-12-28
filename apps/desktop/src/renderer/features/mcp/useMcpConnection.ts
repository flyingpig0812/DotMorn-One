import { useEffect, useState } from 'react';
import { type State, type Client, type Action, type Report } from '../../../shared/mcp.ts';
import './mcp.css';
import { request } from './mcpClient.ts';

export function useMcpConnection() {
  const [state, set] = useState<State>(),
    [rows, list] = useState<Report[]>([]),
    [selected, pick] = useState<Client[]>([]);
  const [message, show] = useState(''),
    [busy, working] = useState(false),
    [expanded, open] = useState<Client>();
  const [plan, preview] = useState<{ action: Action; rows: Report[] }>();
  const [filter, search] = useState(''),
    [result, status] = useState('');
  const [tab, page] = useState(0);
  const [reset, bump] = useState(0);
  async function act(fn: () => Promise<void>) {
    working(true);
    show('');
    try {
      await fn();
    } catch (e) {
      show((e as Error).message.replace(/^.*?Error: /, ''));
    } finally {
      working(false);
    }
  }
  const detect = async () => {
    list((await request({ op: 'detect' })).reports ?? []);
    preview(undefined);
  };
  useEffect(() => {
    let mounted = true;
    const sync = () =>
      request({ op: 'status' })
        .then((r) => {
          if (mounted) set(r);
        })
        .catch(() => show('无法读取服务状态'));
    void sync();
    const t = setInterval(sync, 5000);
    return () => {
      mounted = false;
      clearInterval(t);
    };
  }, []);
  return {
    state,
    busy,
    act,
    show,
    bump,
    set,
    tab,
    page,
    message,
    detect,
    rows,
    pick,
    selected,
    plan,
    preview,
    expanded,
    open,
    reset,
    filter,
    search,
    result,
    status,
  };
}
export type McpConnectionModel = ReturnType<typeof useMcpConnection>;
