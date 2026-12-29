import { tr, uiMessage } from '../../../i18n/index.ts';
import { useState } from 'react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import {
  defaultPropertyView,
  samePropertyView,
  type PropertyViewAction,
  type PropertyViewSettings,
  type PropertyViewState,
} from '../../../shared/property-views.ts';

export function PropertyViewControls({
  saved,
  settings,
  fields,
  disabled,
  change,
  dispatch,
}: {
  saved: PropertyViewState | null;
  settings: PropertyViewSettings;
  fields: string[];
  disabled: boolean;
  change: (settings: PropertyViewSettings) => void;
  dispatch: (action: PropertyViewAction) => Promise<boolean>;
}) {
  const [showColumns, setShowColumns] = useState(false);
  const [nameEditor, setNameEditor] = useState<{ kind: 'create' | 'rename'; name: string } | null>(null);
  const current = saved?.views.find(({ id }) => id === saved.activeId);
  const dirty = !samePropertyView(settings, current?.settings ?? defaultPropertyView);
  const columns = settings.columns ?? fields;
  const columnChoices = [...columns, ...fields.filter((field) => !columns.includes(field))];
  const options = [...new Set([...fields, ...columns, settings.field, settings.sortField ?? ''])]
    .filter(Boolean)
    .sort();
  const locked = disabled || nameEditor !== null;

  function moveColumn(field: string, by: number) {
    const index = columns.indexOf(field);
    const next = index + by;
    if (index < 0 || next < 0 || next >= columns.length) return;
    const reordered = [...columns];
    [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
    change({ ...settings, columns: reordered });
  }

  async function saveName() {
    if (!nameEditor || disabled || !nameEditor.name.trim()) return;
    if (nameEditor.kind === 'create') {
      if (await dispatch({ kind: 'create', name: nameEditor.name, settings })) setNameEditor(null);
    } else if (current && (await dispatch({ kind: 'rename', id: current.id, name: nameEditor.name }))) {
      setNameEditor(null);
    }
  }

  return (
    <>
      <div className="property-view-toolbar">
        <select
          aria-label={tr('database.propertyView')}
          value={saved?.activeId ?? ''}
          disabled={!saved || locked}
          onChange={(event) => void dispatch({ kind: 'select', id: event.target.value || null })}
        >
          <option value="">{tr('database.defaultView')}</option>
          {saved?.views.map((view) => (
            <option key={view.id} value={view.id}>
              {view.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button"
          disabled={!saved || locked}
          onClick={() => setNameEditor({ kind: 'create', name: '' })}
        >
          {tr('database.saveAsNewView')}
        </button>
        {current && (
          <>
            <button
              type="button"
              className="button"
              disabled={locked || !dirty}
              onClick={() => void dispatch({ kind: 'update', id: current.id, settings })}
            >
              {tr('database.updateCurrentView')}
            </button>
            <button
              type="button"
              className="button"
              disabled={locked}
              onClick={() => setNameEditor({ kind: 'rename', name: current.name })}
            >
              {tr('database.renameView')}
            </button>
            <button
              type="button"
              className="button"
              disabled={locked}
              onClick={() => {
                if (window.confirm(tr('interfaceText.deleteView', { name: current.name })))
                  void dispatch({ kind: 'delete', id: current.id });
              }}
            >
              {tr('database.deleteView3')}
            </button>
          </>
        )}
        {dirty && <span className="property-view-unsaved">{tr('database.unsavedViewChanges')}</span>}
      </div>
      {nameEditor && (
        <form
          className="property-view-name-form"
          aria-label={nameEditor.kind === 'create' ? tr('database.saveNewView') : tr('database.renameView')}
          onSubmit={(event) => {
            event.preventDefault();
            void saveName();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !disabled) setNameEditor(null);
          }}
        >
          <input
            aria-label={tr('database.viewName')}
            maxLength={60}
            required
            autoFocus
            value={nameEditor.name}
            disabled={disabled}
            onChange={(event) => setNameEditor({ ...nameEditor, name: event.target.value })}
          />
          <button type="submit" className="button" disabled={disabled || !nameEditor.name.trim()}>
            {tr('database.saveView')}
          </button>
          <button type="button" className="button" disabled={disabled} onClick={() => setNameEditor(null)}>
            {tr('common.cancel')}
          </button>
        </form>
      )}
      <div className="properties-controls">
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label={tr('database.searchProperties')}
            placeholder={tr('database.searchTitlesPathsOrPropertyValues')}
            disabled={locked}
            value={settings.query}
            maxLength={256}
            onChange={(event) => change({ ...settings, query: event.target.value })}
          />
        </label>
        <select
          aria-label={tr('database.filterByProperty')}
          value={settings.field}
          disabled={locked}
          onChange={(event) => change({ ...settings, field: event.target.value })}
        >
          <option value="">{tr('database.allFields')}</option>
          {options.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select
          aria-label={tr('database.sortBy')}
          value={settings.sortField ?? ''}
          disabled={locked}
          onChange={(event) => change({ ...settings, sortField: event.target.value || null })}
        >
          <option value="">{tr('database.sortByNoteName')}</option>
          {options.map((name) => (
            <option key={name} value={name}>
              {tr('database.by')} {name} {tr('database.sort')}
            </option>
          ))}
        </select>
        <select
          aria-label={tr('database.direction')}
          value={settings.descending ? 'desc' : 'asc'}
          disabled={locked}
          onChange={(event) => change({ ...settings, descending: event.target.value === 'desc' })}
        >
          <option value="asc">{tr('database.ascending')}</option>
          <option value="desc">{tr('database.descending')}</option>
        </select>
        <button
          type="button"
          className="button"
          aria-expanded={showColumns}
          aria-controls="property-view-columns"
          disabled={locked}
          onClick={() => setShowColumns(!showColumns)}
        >
          {tr('database.visibleColumns')}
        </button>
      </div>
      {showColumns && (
        <div id="property-view-columns" className="property-view-columns" role="group" aria-label={tr('database.columnSettings')}>
          <button
            type="button"
            className="button"
            disabled={locked || settings.columns === null}
            onClick={() => change({ ...settings, columns: null })}
          >
            {tr('database.showAllColumns')}
          </button>
          <ul>
            {columnChoices.map((field) => {
              const index = columns.indexOf(field);
              return (
                <li key={field}>
                  <label>
                    <input
                      type="checkbox"
                      checked={index >= 0}
                      disabled={locked}
                      onChange={() =>
                        change({
                          ...settings,
                          columns: index >= 0 ? columns.filter((column) => column !== field) : [...columns, field],
                        })
                      }
                    />
                    {field}
                  </label>
                  <button
                    className="icon-button"
                    type="button"
                    title={tr('database.moveUp') + ' ' + field}
                    aria-label={tr('database.moveUp') + ' ' + field}
                    disabled={locked || index <= 0}
                    onClick={() => moveColumn(field, -1)}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    title={tr('database.moveDown') + ' ' + field}
                    aria-label={tr('database.moveDown') + ' ' + field}
                    disabled={locked || index < 0 || index >= columns.length - 1}
                    onClick={() => moveColumn(field, 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}
