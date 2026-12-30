import { tr, uiMessage } from '../../../i18n/index.ts';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import type { BaseViewType } from '../../../shared/bases.ts';
import { BaseCards } from './BaseCards.tsx';
import { BaseTable } from './BaseTable.tsx';
import { previewRows, move, type BaseViewEditorProps } from './baseDraft.ts';
import { useBaseDraft } from './useBaseDraft.ts';
import { useBaseColumns } from './useBaseColumns.tsx';
import { BaseOrder } from './BaseOrder.tsx';

export function BaseViewEditor(props: BaseViewEditorProps) {
  const baseDraftModel = useBaseDraft(props);
  const baseColumnsModel = useBaseColumns(baseDraftModel);
  const {
    dialog,
    pending,
    submit,
    draft,
    error,
    loaded,
    update,
    globalFilters,
    setGlobalFilters,
    setPreview,
    formulas,
    setFormulas,
    preview,
    conflict,
  } = baseDraftModel;
  const { close, view } = props;
  const { optionNodes, groupableOptions, optionText, renderFilterEditor } = baseColumnsModel;
  return (
    <dialog
      ref={dialog}
      className="modal base-editor"
      aria-modal="true"
      aria-labelledby="base-edit-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit(true);
        }}
      >
        <div className="file-action-heading">
          <h2 id="base-edit-title">{view === null ? tr('database.newTableView') : tr('database.configureView')}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label={tr('database.closeConfiguration')}
            disabled={pending}
            onClick={() => close()}
          >
            <X size={16} />
          </button>
        </div>
        {!draft && !error && <p role="status">{tr('database.loadingViewSettings')}</p>}
        {loaded && draft && (
          <div className="base-editor-content">
            <fieldset disabled={pending || !!loaded.locked.name}>
              <label htmlFor="base-view-name">{tr('database.viewName')}</label>
              <input
                id="base-view-name"
                autoFocus={!loaded.locked.name}
                value={draft.name}
                maxLength={120}
                onChange={(event) => update('name', event.target.value)}
              />
              {loaded.locked.name && <p>{uiMessage(loaded.locked.name)}</p>}
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.type}>
              <label htmlFor="base-view-type">{tr('database.layout')}</label>
              <select
                id="base-view-type"
                value={draft.type}
                onChange={(event) => update('type', event.target.value as BaseViewType)}
              >
                <option value="table">{tr('database.tableView')}</option>
                <option value="cards">{tr('database.cardView')}</option>
              </select>
              {draft.type === 'cards' && !loaded.locked.image && (
                <div className="base-editor-row">
                  <label htmlFor="base-card-image">{tr('database.coverImageProperty')}</label>
                  <select
                    id="base-card-image"
                    value={draft.image ?? ''}
                    onChange={(event) => update('image', event.target.value || null)}
                  >
                    <option value="">{tr('database.noCover')}</option>
                    {optionNodes}
                  </select>
                </div>
              )}
            </fieldset>

            <BaseOrder baseDraftModel={baseDraftModel} baseColumnsModel={baseColumnsModel} />

            <fieldset disabled={pending || !!loaded.locked.groupBy}>
              <legend>{tr('database.grouping')}</legend>
              {loaded.locked.groupBy ? (
                <p>{uiMessage(loaded.locked.groupBy)}</p>
              ) : (
                <div className="base-editor-row">
                  <select
                    aria-label={tr('database.groupBy')}
                    value={draft.groupBy?.property ?? ''}
                    onChange={(event) => {
                      const property = event.target.value;
                      update(
                        'groupBy',
                        property ? { property, direction: draft.groupBy?.direction ?? 'ASC' } : null,
                      );
                    }}
                  >
                    <option value="">{tr('database.noGrouping')}</option>
                    {groupableOptions.map((item) => (
                      <option key={item.property} value={item.property}>
                        {optionText(item)}
                      </option>
                    ))}
                  </select>
                  {draft.groupBy && (
                    <select
                      aria-label={tr('database.groupOrder')}
                      value={draft.groupBy.direction}
                      onChange={(event) =>
                        update('groupBy', { ...draft.groupBy!, direction: event.target.value as 'ASC' | 'DESC' })
                      }
                    >
                      <option value="ASC">{tr('database.ascending')}</option>
                      <option value="DESC">{tr('database.descending')}</option>
                    </select>
                  )}
                </div>
              )}
              <p>{tr('database.groupByOnePropertyEmptyValuesAppear')}</p>
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.filters}>
              <legend>{tr('database.viewFilters')}</legend>
              {loaded.globalFilter && <p>{tr('database.globalFiltersAndViewFiltersBothApply')}</p>}
              {loaded.locked.filters ? (
                <p>{uiMessage(loaded.locked.filters)}</p>
              ) : (
                renderFilterEditor('', draft.filters, (next) => update('filters', next))
              )}
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.globalFilters}>
              <legend>{tr('database.globalFiltersAllViewsInThisFile')}</legend>
              {loaded.locked.globalFilters ? (
                <p>{uiMessage(loaded.locked.globalFilters)}</p>
              ) : (
                renderFilterEditor(tr('database.global'), globalFilters, (next) => {
                  setGlobalFilters(next);
                  setPreview(null);
                })
              )}
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.sort}>
              <legend>{tr('database.sort')}</legend>
              {loaded.locked.sort && <p>{uiMessage(loaded.locked.sort)}</p>}
              {draft.sort.map((item, position) => (
                <div className="base-editor-row" key={position}>
                  <select
                    aria-label={tr('database.sortBy') + ' ' + (position + 1)}
                    value={item.property}
                    onChange={(event) =>
                      update(
                        'sort',
                        draft.sort.map((part, index) =>
                          index === position ? { ...part, property: event.target.value } : part,
                        ),
                      )
                    }
                  >
                    {optionNodes}
                  </select>
                  <select
                    aria-label={tr('database.direction') + ' ' + (position + 1)}
                    value={item.direction}
                    onChange={(event) =>
                      update(
                        'sort',
                        draft.sort.map((part, index) =>
                          index === position ? { ...part, direction: event.target.value as 'ASC' | 'DESC' } : part,
                        ),
                      )
                    }
                  >
                    <option value="ASC">{tr('database.ascending')}</option>
                    <option value="DESC">{tr('database.descending')}</option>
                  </select>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={tr('database.increasePriority') + ' ' + (position + 1)}
                    disabled={position === 0}
                    onClick={() => update('sort', move(draft.sort, position, -1))}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={tr('database.decreasePriority') + ' ' + (position + 1)}
                    disabled={position === draft.sort.length - 1}
                    onClick={() => update('sort', move(draft.sort, position, 1))}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={tr('database.removeSort') + ' ' + (position + 1)}
                    onClick={() =>
                      update(
                        'sort',
                        draft.sort.filter((_part, index) => index !== position),
                      )
                    }
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="button"
                disabled={draft.sort.length >= 20}
                onClick={() => update('sort', [...draft.sort, { property: 'file.name', direction: 'ASC' }])}
              >
                {tr('database.addSort')}
              </button>
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.formulas}>
              <legend>{tr('database.formulasReadOnlyColumnsSharedByAll')}</legend>
              {loaded.locked.formulas ? (
                <p>{uiMessage(loaded.locked.formulas)}</p>
              ) : (
                <>
                  {formulas.map((item, position) => (
                    <div className="base-editor-row" key={position}>
                      <input
                        aria-label={tr('database.formulaName') + ' ' + (position + 1)}
                        placeholder={tr('database.nameEGTotal')}
                        maxLength={60}
                        value={item.name}
                        onChange={(event) => {
                          setFormulas(
                            formulas.map((entry, idx) =>
                              idx === position ? { ...entry, name: event.target.value } : entry,
                            ),
                          );
                          setPreview(null);
                        }}
                      />
                      <input
                        aria-label={tr('database.expression') + ' ' + (position + 1)}
                        placeholder={tr('database.eGNoteScore10')}
                        maxLength={1024}
                        value={item.expr}
                        onChange={(event) => {
                          setFormulas(
                            formulas.map((entry, idx) =>
                              idx === position ? { ...entry, expr: event.target.value } : entry,
                            ),
                          );
                          setPreview(null);
                        }}
                      />
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={tr('database.deleteFormula') + ' ' + (position + 1)}
                        onClick={() => {
                          setFormulas(formulas.filter((_entry, idx) => idx !== position));
                          setPreview(null);
                        }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="button"
                    disabled={formulas.length >= 50}
                    onClick={() => setFormulas([...formulas, { name: '', expr: '' }])}
                  >
                    <Plus size={14} />
                    {tr('database.addFormula')}
                  </button>
                </>
              )}
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.limit}>
              <label htmlFor="base-limit">{tr('database.rowLimit')}</label>
              <input
                id="base-limit"
                type="number"
                min="0"
                step="1"
                placeholder={tr('database.unlimited')}
                value={draft.limit}
                onChange={(event) => update('limit', event.target.value)}
              />
              {loaded.locked.limit && <p>{uiMessage(loaded.locked.limit)}</p>}
            </fieldset>
          </div>
        )}
        {preview && (
          <section className="base-editor-preview" aria-label={tr('database.draftPreview')}>
            {preview.error ? (
              <p role="alert">{uiMessage(preview.error)}</p>
            ) : (
              <>
                <p role="status">
                  {tr('database.total2')} {preview.rows.length} {tr('database.notes2')}{preview.groups ? tr('interfaceText.groupCount', { count: preview.groups.length }) : ''}
                  {preview.rows.length > previewRows ? tr('database.previewFirst') + ' ' + previewRows + ' ' + tr('database.rows') : ''}
                </p>
                {!!preview.rows.length && (
                  <div className="properties-scroll base-scroll">
                    {preview.viewType === 'cards' ? (
                      <BaseCards result={preview} visible={previewRows} />
                    ) : (
                      <BaseTable result={preview} visible={previewRows} />
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )}
        {error && (
          <p role="alert" className="modal-error">
            {uiMessage(error)}
          </p>
        )}
        <div className="modal-actions">
          {conflict && (
            <button type="button" className="button" onClick={() => close(true)}>
              {tr('database.discardDraftAndReload')}
            </button>
          )}
          <button type="button" className="button" onClick={() => close()} disabled={pending}>
            {tr('common.cancel')}
          </button>
          <button
            type="button"
            className="button"
            disabled={!draft || pending || conflict}
            onClick={() => void submit(false)}
          >
            {tr('database.preview')}
          </button>
          <button type="submit" className="button primary" disabled={!draft || pending || conflict}>
            {tr('common.save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
