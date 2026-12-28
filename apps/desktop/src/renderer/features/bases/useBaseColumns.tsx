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
    return Object.hasOwn(fileLabels, item.property) ? fileLabels[item.property] : item.label;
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

  function renderFilterEditor(prefix: string, filter: FilterDraft, onChange: (next: FilterDraft) => void) {
    const setCondition = (position: number, next: Condition) => {
      onChange({
        ...filter,
        conditions: filter.conditions.map((condition, index) => (position === index ? next : condition)),
      });
    };
    return (
      <>
        <select
          aria-label={prefix + '筛选条件组合'}
          value={filter.mode}
          onChange={(event) => onChange({ ...filter, mode: event.target.value as BaseFilter['mode'] })}
        >
          <option value="and">全部满足</option>
          <option value="or">任一满足</option>
          <option value="not">均不满足</option>
        </select>
        {filter.conditions.map((condition, position) => (
          <div className="base-editor-row" key={position}>
            {'folder' in condition ? (
              <input
                aria-label={prefix + '筛选目录 ' + (position + 1)}
                placeholder="笔记库相对目录"
                maxLength={240}
                value={condition.folder}
                onChange={(event) => setCondition(position, { folder: event.target.value })}
              />
            ) : 'tag' in condition ? (
              <input
                aria-label={prefix + '筛选标签 ' + (position + 1)}
                placeholder="标签名（无需 #）"
                maxLength={120}
                value={condition.tag}
                onChange={(event) => setCondition(position, { tag: event.target.value })}
              />
            ) : 'link' in condition ? (
              <input
                aria-label={prefix + '筛选链接 ' + (position + 1)}
                placeholder="链接目标笔记名"
                maxLength={240}
                value={condition.link}
                onChange={(event) => setCondition(position, { link: event.target.value })}
              />
            ) : (
              <>
                <select
                  aria-label={prefix + '筛选字段 ' + (position + 1)}
                  value={condition.property}
                  onChange={(event) => setCondition(position, { ...condition, property: event.target.value })}
                >
                  {optionNodes}
                </select>
                <select
                  aria-label={prefix + '比较条件 ' + (position + 1)}
                  value={condition.operator}
                  onChange={(event) =>
                    setCondition(position, { ...condition, operator: event.target.value as BaseComparison })
                  }
                >
                  {operators.map(([value, label]) => (
                    <option value={value} key={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={prefix + '筛选值类型 ' + (position + 1)}
                  value={condition.kind}
                  onChange={(event) => {
                    const kind = event.target.value as ValueKind;
                    setCondition(position, { ...condition, kind, input: kind === 'boolean' ? 'true' : '' });
                  }}
                >
                  <option value="string">文本/日期</option>
                  <option value="number">数字</option>
                  <option value="boolean">是／否</option>
                  <option value="null">空值</option>
                </select>
                {condition.kind === 'boolean' ? (
                  <select
                    aria-label={prefix + '筛选值 ' + (position + 1)}
                    value={condition.input}
                    onChange={(event) => setCondition(position, { ...condition, input: event.target.value })}
                  >
                    <option value="true">是</option>
                    <option value="false">否</option>
                  </select>
                ) : (
                  condition.kind !== 'null' && (
                    <input
                      aria-label={prefix + '筛选值 ' + (position + 1)}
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
              aria-label={'移除' + prefix + '条件 ' + (position + 1)}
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
            添加{prefix}目录条件
          </button>
          <button
            type="button"
            className="button"
            disabled={filter.conditions.length >= 20}
            onClick={() => onChange({ ...filter, conditions: [...filter.conditions, { tag: '' }] })}
          >
            添加{prefix}标签条件
          </button>
          <button
            type="button"
            className="button"
            disabled={filter.conditions.length >= 20}
            onClick={() => onChange({ ...filter, conditions: [...filter.conditions, { link: '' }] })}
          >
            添加{prefix}链接条件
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
            添加{prefix}属性条件
          </button>
        </div>
      </>
    );
  }
  return { optionNodes, groupableOptions, optionText, renderFilterEditor, options, nextColumn, addable };
}
export type BaseColumnsModel = ReturnType<typeof useBaseColumns>;
