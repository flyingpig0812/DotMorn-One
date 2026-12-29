import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { Fragment, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react';
import type { BaseResult, BaseRow } from '../../../shared/bases.ts';
import type { NotePropertyValue } from '../../../shared/contracts.ts';
import { PropertyCell, type PropertyCellController } from './PropertyCellEditor.tsx';

function cellText(value: NotePropertyValue | null) {
  if (value === null) return '';
  if (Array.isArray(value)) return value.join('、');
  if (typeof value === 'boolean') return value ? '是' : '否';
  return String(value);
}

export function BaseTable({
  result,
  visible,
  busy,
  open,
  editor,
  selectedPaths,
  onToggleRow,
  onToggleAll,
}: {
  result: BaseResult;
  visible: number;
  busy?: boolean;
  open?: (path: string) => Promise<void>;
  editor?: PropertyCellController;
  selectedPaths?: Set<string>;
  onToggleRow?: (path: string) => void;
  onToggleAll?: (paths: string[], checked: boolean) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const selectable = !!selectedPaths && !!onToggleRow;
  const shownRows = result.rows.slice(0, visible);
  const allSelected = selectable && shownRows.length > 0 && shownRows.every((row) => selectedPaths.has(row.path));

  function toggleGroup(key: string) {
    setCollapsed((current) => ({ ...current, [key]: !current[key] }));
  }

  function renderRow(row: BaseRow) {
    return (
      <tr key={row.path} className={selectedPaths?.has(row.path) ? 'base-row-selected' : undefined}>
        {selectable && (
          <td className="base-select-cell">
            <input
              type="checkbox"
              aria-label={tr('database.select') + ' ' + row.title}
              checked={selectedPaths.has(row.path)}
              disabled={busy}
              onChange={() => onToggleRow(row.path)}
            />
          </td>
        )}
        {row.cells.map((value, position) => {
          const { field, label, formula } = result.columns[position];
          const cellError = row.cellErrors?.[position];
          if (cellError) {
            return (
              <td key={position} className="base-cell-error" title={uiMessage(cellError)}>
                ⚠ {uiMessage(cellError)}
              </td>
            );
          }
          const display = cellText(value);
          const readOnly = formula || row.readOnlyCells?.includes(position);
          return (
            <td
              key={position}
              title={editor && readOnly ? (formula ? tr('database.formulaColumnsAreReadOnly') : tr('database.editThisPropertyInTheSourceNote')) : undefined}
            >
              {editor && field && !readOnly ? (
                <PropertyCell
                  editor={editor}
                  path={row.path}
                  field={field}
                  column={position}
                  label={uiLabel(label)}
                  display={display}
                />
              ) : value === null ? (
                '—'
              ) : (
                display
              )}
            </td>
          );
        })}
        <td>
          {open ? (
            <button
              type="button"
              className="property-note"
              title={row.path}
              disabled={busy}
              onClick={() => void open(row.path)}
            >
              <span>{row.title}</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          ) : (
            <span title={row.path}>{row.title}</span>
          )}
        </td>
      </tr>
    );
  }

  function renderSummaryRow(key: string, label: string, summaries: Record<number, string>) {
    return (
      <tr key={key} className="base-summary-row">
        {selectable && <td />}
        {result.columns.map((_column, position) => (
          <td key={position}>{summaries[position] ?? ''}</td>
        ))}
        <td className="base-summary-label">{uiLabel(label)}</td>
      </tr>
    );
  }

  const colSpan = result.columns.length + 1 + (selectable ? 1 : 0);

  let remaining = visible;
  const visibleGroups = result.groups
    ?.map((group) => {
      const rows = remaining > 0 ? group.rows.slice(0, remaining) : [];
      remaining -= rows.length;
      return { ...group, rows };
    })
    .filter((group) => group.rows.length > 0);

  return (
    <table aria-label={tr('database.baseResults')}>
      <thead>
        <tr>
          {selectable && (
            <th scope="col" className="base-select-cell">
              <input
                type="checkbox"
                aria-label={tr('database.selectAllRows')}
                checked={allSelected}
                disabled={busy || !shownRows.length}
                onChange={(event) =>
                  onToggleAll?.(
                    shownRows.map((row) => row.path),
                    event.target.checked,
                  )
                }
              />
            </th>
          )}
          {result.columns.map((column, position) => (
            <th key={position} scope="col" title={column.property}>
              {column.label}
              {column.formula ? ' ƒ' : ''}
            </th>
          ))}
          <th scope="col">{tr('database.sourceNote')}</th>
        </tr>
      </thead>
      <tbody>
        {visibleGroups
          ? visibleGroups.map((group) => {
              const isCollapsed = !!collapsed[group.key];
              return (
                <Fragment key={group.key}>
                  <tr className="base-group-row">
                    <td colSpan={colSpan}>
                      <button
                        type="button"
                        className="base-group-toggle"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleGroup(group.key)}
                      >
                        {isCollapsed ? (
                          <ChevronRight size={15} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={15} aria-hidden="true" />
                        )}
                        <span className={group.empty ? 'base-group-empty' : undefined}>{group.label}</span>
                        <span className="base-group-count">{group.count}</span>
                      </button>
                    </td>
                  </tr>
                  {!isCollapsed && group.rows.map(renderRow)}
                  {!isCollapsed &&
                    group.summaries &&
                    renderSummaryRow('sum:' + group.key, '组小计', group.summaries)}
                </Fragment>
              );
            })
          : shownRows.map(renderRow)}
      </tbody>
      {result.summaries && <tfoot>{renderSummaryRow('sum:total', '总计', result.summaries)}</tfoot>}
    </table>
  );
}
