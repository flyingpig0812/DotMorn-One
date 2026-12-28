import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import type { BaseSummaryKind } from '../../../shared/bases.ts';
import { summaryOptions, move } from './baseDraft.ts';
import type { BaseDraftModel } from './useBaseDraft.ts';
import type { BaseColumnsModel } from './useBaseColumns.tsx';

type Props = { baseDraftModel: BaseDraftModel; baseColumnsModel: BaseColumnsModel };
export function BaseOrder({ baseDraftModel, baseColumnsModel }: Props) {
  const { pending, loaded, draft, aliases, setAliases, setPreview, conflict, setError, update, setColumnToAdd } =
    baseDraftModel;
  const { options, optionText, nextColumn, addable } = baseColumnsModel;
  if (!draft || !loaded) return null;
  return (
    <>
      <fieldset disabled={pending || !!loaded.locked.order}>
        <legend>显示列、别名与汇总</legend>
        {loaded.locked.order && <p>{loaded.locked.order}</p>}
        {draft.order.map((property, position) => {
          const item = options.find((entry) => entry.property === property);
          const label = item ? optionText(item) : property;
          const currentAlias = Object.hasOwn(aliases, property) ? (aliases[property] ?? '') : (item?.alias ?? '');
          const hasSavedAlias = !!item?.alias && aliases[property] !== null;
          return (
            <div className="base-editor-row" key={position}>
              <span title={property}>{label}</span>
              {item && (
                <div className="base-editor-alias">
                  <input
                    aria-label={label + '的列别名'}
                    placeholder="列别名"
                    maxLength={120}
                    value={currentAlias}
                    disabled={!item.aliasEditable}
                    onChange={(event) => {
                      setAliases({ ...aliases, [property]: event.target.value });
                      setPreview(null);
                      if (!conflict) setError('');
                    }}
                  />
                  {hasSavedAlias && item.aliasEditable && (
                    <button
                      type="button"
                      className="icon-button"
                      title={
                        item.usedBy.length ? '移除别名（影响视图：' + item.usedBy.join('、') + '）' : '移除列别名'
                      }
                      aria-label={'移除列别名 ' + label}
                      onClick={() => {
                        setAliases({ ...aliases, [property]: null });
                        setPreview(null);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                  {item.usedBy.length > 0 && <small>共享视图 · {item.usedBy.join('、')}</small>}
                </div>
              )}
              {!loaded.locked.summaries && draft.type === 'table' && (
                <select
                  aria-label={label + '的汇总方式'}
                  value={draft.summaries[property] ?? ''}
                  onChange={(event) => {
                    const next = { ...draft.summaries };
                    const val = event.target.value as BaseSummaryKind | '';
                    if (val) next[property] = val;
                    else delete next[property];
                    update('summaries', next);
                  }}
                >
                  {summaryOptions.map(([val, text]) => (
                    <option key={val} value={val}>
                      {text}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="icon-button"
                aria-label={'上移列 ' + label}
                disabled={position === 0}
                onClick={() => update('order', move(draft.order, position, -1))}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={'下移列 ' + label}
                disabled={position === draft.order.length - 1}
                onClick={() => update('order', move(draft.order, position, 1))}
              >
                <ArrowDown size={14} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={'移除列 ' + label}
                onClick={() =>
                  update(
                    'order',
                    draft.order.filter((_item, index) => index !== position),
                  )
                }
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
        <div className="base-editor-row">
          <select
            aria-label="可添加的列"
            value={nextColumn}
            disabled={!nextColumn}
            onChange={(event) => setColumnToAdd(event.target.value)}
          >
            {addable.map((item) => (
              <option key={item.property} value={item.property}>
                {optionText(item)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button"
            disabled={!nextColumn || draft.order.length >= 100}
            onClick={() => update('order', [...draft.order, nextColumn])}
          >
            <Plus size={14} />
            添加列
          </button>
        </div>
        <p>列别名在此数据库的视图之间共享；移除共享别名会同时影响上述视图。</p>
      </fieldset>
    </>
  );
}
