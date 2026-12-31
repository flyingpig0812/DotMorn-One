import { useState } from 'react';
import { tr } from '../../../i18n/index.ts';
import type { ToolDetection } from '../../../shared/mcp.ts';

function label(name: string) {
  switch (name) {
    case 'Lingma':
      return tr('mcp.lingma');
    case 'Doubao':
      return tr('mcp.doubao');
    case 'Yuanbao':
      return tr('mcp.yuanbao');
    default:
      return name;
  }
}

export function OtherAiTools({ tools }: { tools: ToolDetection[] }) {
  const [query, search] = useState('');
  if (!tools.length) return null;
  const rank = { application: 0, profile: 1, none: 2 };
  const detected = tools.filter((t) => t.evidence !== 'none');
  const found = detected.length;
  const summary = detected
    .slice(0, 3)
    .map((t) => label(t.name))
    .join(' · ');
  const visible = tools
    .filter(({ name }) => (name + ' ' + label(name)).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => rank[a.evidence] - rank[b.evidence]);
  return (
    <details className="mcp-discovery">
      <summary>
        {tr('mcp.otherTools')} · {tr('mcp.readOnlyScan', { found, total: tools.length })}
        {found > 0 && (
          <span>
            {' '}
            · {summary}
            {found > 3 && ' …'}
          </span>
        )}
      </summary>
      <p>{tr('mcp.readOnlyHint')}</p>
      <input
        type="search"
        aria-label={tr('mcp.filterTools')}
        placeholder={tr('mcp.filterTools')}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {!visible.length && <p>{tr('mcp.noToolMatches')}</p>}
      <ul>
        {visible.map(({ name, evidence }) => (
          <li key={name}>
            <span>{label(name)}</span>
            <small className={evidence === 'application' ? 'connected' : ''}>
              {evidence === 'application'
                ? tr('mcp.appFound')
                : evidence === 'profile'
                  ? tr('mcp.profileFound')
                  : tr('mcp.notFound')}
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}
