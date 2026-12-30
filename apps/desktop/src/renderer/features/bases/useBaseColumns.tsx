import { tr, uiLabel } from '../../../i18n/index.ts';
import { X } from 'lucide-react';
import type { BaseComparison, BaseEditorState, BaseFilter } from '../../../shared/bases.ts';
import { ValueKind, Condition, FilterDraft, operators, fileLabels } from './baseDraft.ts';
import type { BaseDraftModel } from './useBaseDraft.ts';

export function useBaseColumns(baseDraftModel: BaseDraftModel) {
  const { formulas, loaded, draft, columnToAdd } = baseDraftModel;
  const extraFormulaOptions = formulas
    .map((item) => item.name.trim())
    .filter((name) => name && !(loaded?.options ?? []).some((opt) => opt.property === 'formula.' + name))
    .map((name) => ({
      property: 'formula.' + name,
      alias: '',
      label: 'formula.' + name,
      usedBy: [],
      aliasEditable: false,
      groupable: true,
      formula: true,
    }));
  const options = [...(loaded?.options ?? []), ...extraFormulaOptions];
  const groupableOptions = options.filter((item) => item.groupable);
  const optionText = (item: BaseEditorState['options'][number]) => {
    if (item.alias) return item.alias + ' · ' + item.property;
    return Object.hasOwn(fileLabels, item.property) ? uiLabel(fileLabels[item.property]) : item.label;
  };
  const optionNodes = options.map((item) => (
    <option key={item.property} value={item.property}>
      {optionText(item)}
    </option>
  ));
  const addable = options.filter((item) => !draft?.order.includes(item.property));
  const nextColumn = addable.some((item) => item.property === columnToAdd)
    ? columnToAdd
    : (addable[0]?.property ?? '');

  function renderFilterEditor(scope: string, filter: FilterDraft, onChange: (next: FilterDraft) => void) {
    const prefix = scope ? scope + ' ' : '';
    const setCondition = (position: number, next: Condition) => {
      onChange({
        ...filter,
        conditions: filter.conditions.map((condition, index) => (position === index ? next : condition)),
      });
    };
    return (
      <>
        <select
          aria-label={prefix + tr('database.filterLogic')}
          value={filter.mode}
          onChange={(event) => onChange({ ...filter, mode: event.target.value as BaseFilter['mode'] })}
        >
          <option value="and">{tr('database.matchAll')}</option>
          <option value="or">{tr('database.matchAny')}</option>
          <option value="not">{tr('database.matchNone')}</option>
        </select>
        {filter.conditions.map((condition, position) => (
          <div className="base-editor-row" key={position}>
            {'folder' in condition ? (
              <input
                aria-label={prefix + tr('database.filterFolder') + ' ' + (position + 1)}
                placeholder={tr('database.vaultRelativeFolder')}
                maxLength={240}
                value={condition.folder}
                onChange={(event) => setCondition(position, { folder: event.target.value })}
              />
            ) : 'tag' in condition ? (
              <input
                aria-label={prefix + tr('database.filterTags') + ' ' + (position + 1)}
                placeholder={tr('database.tagWithout')}
                maxLength={120}
                value={condition.tag}
                onChange={(event) => setCondition(position, { tag: event.target.value })}
              />
            ) : 'link' in condition ? (
              <input
                aria-label={prefix + tr('database.filterLinks') + ' ' + (position + 1)}
                placeholder={tr('database.targetNoteName')}
                maxLength={240}
                value={condition.link}
                onChange={(event) => setCondition(position, { link: event.target.value })}
              />
            ) : (
              <>
                <select
                  aria-label={prefix + tr('database.filterField') + ' ' + (position + 1)}
                  value={condition.property}
                  onChange={(event) => setCondition(position, { ...condition, property: event.target.value })}
                >
                  {optionNodes}
                </select>
                <select
                  aria-label={prefix + tr('database.operator') + ' ' + (position + 1)}
                  value={condition.operator}
                  onChange={(event) =>
                    setCondition(position, { ...condition, operator: event.target.value as BaseComparison })
                  }
                >
                  {operators.map(([value, label]) => (
                    <option value={value} key={value}>
                      {uiLabel(label)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={prefix + tr('database.filterValueType') + ' ' + (position + 1)}
                  value={condition.kind}
                  onChange={(event) => {
                    const kind = event.target.value as ValueKind;
                    setCondition(position, { ...condition, kind, input: kind === 'boolean' ? 'true' : '' });
                  }}
                >
                  <option value="string">{tr('database.textDate')}</option>
                  <option value="number">{tr('database.number')}</option>
                  <option value="boolean">{tr('database.yesNo')}</option>
                  <option value="null">{tr('database.empty')}</option>
                </select>
                {condition.kind === 'boolean' ? (
                  <select
                    aria-label={prefix + tr('database.filterValue') + ' ' + (position + 1)}
                    value={condition.input}
                    onChange={(event) => setCondition(position, { ...condition, input: event.target.value })}
                  >
                    <option value="true">{tr('database.yes')}</option>
                    <option value="false">{tr('database.no')}</option>
                  </select>
                ) : (
                  condition.kind !== 'null' && (
                    <input
                      aria-label={prefix + tr('database.filterValue') + ' ' + (position + 1)}
                      value={condition.input}
                      type={condition.kind === 'number' ? 'number' : 'text'}
                      step="any"
                      maxLength={300}
                      onChange={(event) => setCondition(position, { ...condition, input: event.target.value })}
                    />
                  )
                )}
              </>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label={tr('background.remove') + ' ' + prefix + tr('database.condition') + ' ' + (position + 1)}
              onClick={() =>
                onChange({ ...filter, conditions: filter.conditions.filter((_item, index) => index !== position) })
              }
            >
              <X size={14} />
            </button>
          </div>
        ))}
        <div className="base-editor-row">
          <button
            type="button"
            className="button"
            disabled={filter.conditions.length >= 20}
            onClick={() => onChange({ ...filter, conditions: [...filter.conditions, { folder: '' }] })}
          >
            {tr('files.add')} {prefix}{tr('database.folderCondition')}
          </button>
          <button
            type="button"
            className="button"
            disabled={filter.conditions.length >= 20}
            onClick={() => onChange({ ...filter, conditions: [...filter.conditions, { tag: '' }] })}
          >
            {tr('files.add')} {prefix}{tr('database.tagCondition')}
          </button>
          <button
            type="button"
            className="button"
            disabled={filter.conditions.length >= 20}
            onClick={() => onChange({ ...filter, conditions: [...filter.conditions, { link: '' }] })}
          >
            {tr('files.add')} {prefix}{tr('database.linkCondition')}
          </button>
          <button
            type="button"
            className="button"
            disabled={filter.conditions.length >= 20}
            onClick={() =>
              onChange({
                ...filter,
                conditions: [
                  ...filter.conditions,
                  { property: 'file.name', operator: '==', kind: 'string', input: '' },
                ],
              })
            }
          >
            {tr('files.add')} {prefix}{tr('database.propertyCondition')}
          </button>
        </div>
      </>
    );
  }
  return { optionNodes, groupableOptions, optionText, renderFilterEditor, options, nextColumn, addable };
}
export type BaseColumnsModel = ReturnType<typeof useBaseColumns>;
