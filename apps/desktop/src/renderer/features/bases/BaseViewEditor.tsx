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
          <h2 id="base-edit-title">{view === null ? '新增表格视图' : '配置视图'}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭配置"
            disabled={pending}
            onClick={() => close()}
          >
            <X size={16} />
          </button>
        </div>
        {!draft && !error && <p role="status">正在读取视图配置…</p>}
        {loaded && draft && (
          <div className="base-editor-content">
            <fieldset disabled={pending || !!loaded.locked.name}>
              <label htmlFor="base-view-name">视图名称</label>
              <input
                id="base-view-name"
                autoFocus={!loaded.locked.name}
                value={draft.name}
                maxLength={120}
                onChange={(event) => update('name', event.target.value)}
              />
              {loaded.locked.name && <p>{loaded.locked.name}</p>}
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.type}>
              <label htmlFor="base-view-type">视图布局</label>
              <select
                id="base-view-type"
                value={draft.type}
                onChange={(event) => update('type', event.target.value as BaseViewType)}
              >
                <option value="table">表格视图</option>
                <option value="cards">卡片视图</option>
              </select>
              {draft.type === 'cards' && !loaded.locked.image && (
                <div className="base-editor-row">
                  <label htmlFor="base-card-image">封面图属性</label>
                  <select
                    id="base-card-image"
                    value={draft.image ?? ''}
                    onChange={(event) => update('image', event.target.value || null)}
                  >
                    <option value="">无封面图</option>
                    {optionNodes}
                  </select>
                </div>
              )}
            </fieldset>

            <BaseOrder baseDraftModel={baseDraftModel} baseColumnsModel={baseColumnsModel} />

            <fieldset disabled={pending || !!loaded.locked.groupBy}>
              <legend>分组</legend>
              {loaded.locked.groupBy ? (
                <p>{loaded.locked.groupBy}</p>
              ) : (
                <div className="base-editor-row">
                  <select
                    aria-label="分组字段"
                    value={draft.groupBy?.property ?? ''}
                    onChange={(event) => {
                      const property = event.target.value;
                      update(
                        'groupBy',
                        property ? { property, direction: draft.groupBy?.direction ?? 'ASC' } : null,
                      );
                    }}
                  >
                    <option value="">不分组</option>
                    {groupableOptions.map((item) => (
                      <option key={item.property} value={item.property}>
                        {optionText(item)}
                      </option>
                    ))}
                  </select>
                  {draft.groupBy && (
                    <select
                      aria-label="分组顺序"
                      value={draft.groupBy.direction}
                      onChange={(event) =>
                        update('groupBy', { ...draft.groupBy!, direction: event.target.value as 'ASC' | 'DESC' })
                      }
                    >
                      <option value="ASC">升序</option>
                      <option value="DESC">降序</option>
                    </select>
                  )}
                </div>
              )}
              <p>按单个属性分组，空值归入末尾的「未设置」组，计数按当前展示行数统计。</p>
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.filters}>
              <legend>视图筛选条件</legend>
              {loaded.globalFilter && <p>此数据库的全局筛选会与视图筛选同时生效。</p>}
              {loaded.locked.filters ? (
                <p>{loaded.locked.filters}</p>
              ) : (
                renderFilterEditor('', draft.filters, (next) => update('filters', next))
              )}
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.globalFilters}>
              <legend>文件级全局筛选（影响本文件所有视图）</legend>
              {loaded.locked.globalFilters ? (
                <p>{loaded.locked.globalFilters}</p>
              ) : (
                renderFilterEditor('全局', globalFilters, (next) => {
                  setGlobalFilters(next);
                  setPreview(null);
                })
              )}
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.sort}>
              <legend>排序</legend>
              {loaded.locked.sort && <p>{loaded.locked.sort}</p>}
              {draft.sort.map((item, position) => (
                <div className="base-editor-row" key={position}>
                  <select
                    aria-label={'排序字段 ' + (position + 1)}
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
                    aria-label={'排序方向 ' + (position + 1)}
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
                    <option value="ASC">升序</option>
                    <option value="DESC">降序</option>
                  </select>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={'提高排序优先级 ' + (position + 1)}
                    disabled={position === 0}
                    onClick={() => update('sort', move(draft.sort, position, -1))}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={'降低排序优先级 ' + (position + 1)}
                    disabled={position === draft.sort.length - 1}
                    onClick={() => update('sort', move(draft.sort, position, 1))}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={'移除排序 ' + (position + 1)}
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
                添加排序
              </button>
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.formulas}>
              <legend>公式定义（只读计算列，所有视图共享）</legend>
              {loaded.locked.formulas ? (
                <p>{loaded.locked.formulas}</p>
              ) : (
                <>
                  {formulas.map((item, position) => (
                    <div className="base-editor-row" key={position}>
                      <input
                        aria-label={'公式名称 ' + (position + 1)}
                        placeholder="名称（如 total）"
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
                        aria-label={'公式表达式 ' + (position + 1)}
                        placeholder="如 note.score * 10"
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
                        aria-label={'删除公式 ' + (position + 1)}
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
                    添加公式
                  </button>
                </>
              )}
            </fieldset>

            <fieldset disabled={pending || !!loaded.locked.limit}>
              <label htmlFor="base-limit">最大行数</label>
              <input
                id="base-limit"
                type="number"
                min="0"
                step="1"
                placeholder="不限"
                value={draft.limit}
                onChange={(event) => update('limit', event.target.value)}
              />
              {loaded.locked.limit && <p>{loaded.locked.limit}</p>}
            </fieldset>
          </div>
        )}
        {preview && (
          <section className="base-editor-preview" aria-label="草稿预览">
            {preview.error ? (
              <p role="alert">{preview.error}</p>
            ) : (
              <>
                <p role="status">
                  共 {preview.rows.length} 条笔记{preview.groups ? `，分 ${preview.groups.length} 组` : ''}
                  {preview.rows.length > previewRows ? '，预览前 ' + previewRows + ' 条' : ''}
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
            {error}
          </p>
        )}
        <div className="modal-actions">
          {conflict && (
            <button type="button" className="button" onClick={() => close(true)}>
              放弃草稿并重新读取
            </button>
          )}
          <button type="button" className="button" onClick={() => close()} disabled={pending}>
            取消
          </button>
          <button
            type="button"
            className="button"
            disabled={!draft || pending || conflict}
            onClick={() => void submit(false)}
          >
            预览
          </button>
          <button type="submit" className="button primary" disabled={!draft || pending || conflict}>
            保存
          </button>
        </div>
      </form>
    </dialog>
  );
}
