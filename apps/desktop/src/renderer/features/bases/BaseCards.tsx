import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react';
import type { BaseResult, BaseRow } from '../../../shared/bases.ts';
import type { NotePropertyValue } from '../../../shared/contracts.ts';

function cellText(value: NotePropertyValue | null) {
  if (value === null) return '—';
  if (Array.isArray(value)) return value.join('、');
  if (typeof value === 'boolean') return value ? '是' : '否';
  return String(value);
}

function CardImage({ note, source }: { note: string; source: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void hostPlatform.attachments
      .image(note, source)
      .then((value) => {
        if (active) setDataUrl(value);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [note, source]);
  if (!dataUrl) return null;
  return (
    <div className="base-card-cover">
      <img src={dataUrl} alt="" loading="lazy" />
    </div>
  );
}

export function BaseCards({
  result,
  visible,
  busy,
  open,
}: {
  result: BaseResult;
  visible: number;
  busy?: boolean;
  open?: (path: string) => Promise<void>;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  function renderCard(row: BaseRow) {
    return (
      <article key={row.path} className="base-card">
        {row.image && <CardImage note={row.path} source={row.image} />}
        <div className="base-card-body">
          <div className="base-card-header">
            {open ? (
              <button
                type="button"
                className="property-note"
                title={row.path}
                disabled={busy}
                onClick={() => void open(row.path)}
              >
                <span>{row.title}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            ) : (
              <strong title={row.path}>{row.title}</strong>
            )}
          </div>
          <dl className="base-card-fields">
            {result.columns.map((column, position) => {
              const error = row.cellErrors?.[position];
              return (
                <div key={position} className="base-card-field">
                  <dt title={column.property}>{column.label}</dt>
                  <dd className={error ? 'base-cell-error' : undefined} title={uiMessage(error)}>
                    {error ? '⚠ ' + uiMessage(error) : cellText(row.cells[position])}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      </article>
    );
  }

  let remaining = visible;
  const visibleGroups = result.groups
    ?.map((group) => {
      const rows = remaining > 0 ? group.rows.slice(0, remaining) : [];
      remaining -= rows.length;
      return { ...group, rows };
    })
    .filter((group) => group.rows.length > 0);

  if (visibleGroups) {
    return (
      <div className="base-cards-groups" aria-label={tr('database.baseCards')}>
        {visibleGroups.map((group) => {
          const isCollapsed = !!collapsed[group.key];
          return (
            <section key={group.key} className="base-cards-group">
              <button
                type="button"
                className="base-group-toggle"
                aria-expanded={!isCollapsed}
                onClick={() => setCollapsed((current) => ({ ...current, [group.key]: !current[group.key] }))}
              >
                {isCollapsed ? (
                  <ChevronRight size={15} aria-hidden="true" />
                ) : (
                  <ChevronDown size={15} aria-hidden="true" />
                )}
                <span className={group.empty ? 'base-group-empty' : undefined}>{group.label}</span>
                <span className="base-group-count">{group.count}</span>
              </button>
              {!isCollapsed && <div className="base-cards-grid">{group.rows.map(renderCard)}</div>}
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div className="base-cards-grid" aria-label={tr('database.baseCards')}>
      {result.rows.slice(0, visible).map(renderCard)}
    </div>
  );
}
