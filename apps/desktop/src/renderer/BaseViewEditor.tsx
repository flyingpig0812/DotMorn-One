import {platform as hostPlatform} from '../platform/index.ts';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import type {
  BaseComparison,
  BaseCondition,
  BaseEditorState,
  BaseFilter,
  BaseResult,
  BaseSummaryKind,
  BaseViewFields,
  BaseViewPatch,
  BaseViewType,
} from '../shared/bases.ts';
import { BaseCards } from './BaseCards.tsx';
import { BaseTable } from './BaseTable.tsx';

type ValueKind = 'string' | 'number' | 'boolean' | 'null';
type Condition =
  | { folder: string }
  | { tag: string }
  | { link: string }
  | { property: string; operator: BaseComparison; kind: ValueKind; input: string };

type FilterDraft = { mode: BaseFilter['mode']; conditions: Condition[] };
type Draft = Omit<BaseViewFields, 'filters' | 'limit'> & {
  filters: FilterDraft;
  limit: string;
};

const operators: [BaseComparison, string][] = [
  ['==', '等于'], ['!=', '不等于'], ['contains', '包含'], ['!contains', '不包含'],
  ['>', '大于'], ['>=', '大于等于'], ['<', '小于'], ['<=', '小于等于'],
];
const summaryOptions: [BaseSummaryKind | '', string][] = [
  ['', '不汇总'], ['count', '计数'], ['sum', '求和'], ['avg', '平均值'], ['min', '最小值'], ['max', '最大值'],
];
const fileLabels: Record<string, string> = {
  'file.name': '文件名', 'file.basename': '名称', 'file.path': '文件路径', 'file.folder': '所属目录', 'file.ext': '扩展名',
};
const previewRows = 8;

function filterDraftFor(filter: BaseFilter): FilterDraft {
  return {
    mode: filter.mode,
    conditions: filter.conditions.map((condition): Condition => {
      if ('folder' in condition || 'tag' in condition || 'link' in condition) return condition;
      const { property, operator, value } = condition;
      const kind = value === null ? 'null' : typeof value as ValueKind;
      return { property, operator, kind, input: value === null ? '' : String(value) };
    }),
  };
}

function draftFor(fields: BaseViewFields): Draft {
  return {
    ...fields,
    limit: fields.limit === null ? '' : String(fields.limit),
    filters: filterDraftFor(fields.filters),
  };
}

function serializeFilters(filters: FilterDraft): BaseFilter {
  const conditions: BaseCondition[] = filters.conditions.map((condition) => {
    if ('folder' in condition) return { folder: condition.folder.trim() };
    if ('tag' in condition) return { tag: condition.tag.trim().replace(/^#/u, '') };
    if ('link' in condition) return { link: condition.link.trim() };
    const { input, kind, property, operator } = condition;
    let value: string | number | boolean | null = input;
    if (kind === 'number') {
      if (!input.trim() || !Number.isFinite(Number(input))) throw new Error('请输入有效的筛选数字。');
      value = Number(input);
    } else if (kind === 'null') value = null;
    else if (kind === 'boolean') value = input === 'true';
    return { property, operator, value };
  });
  return { mode: filters.mode, conditions };
}

function move<T>(items: T[], position: number, direction: number) {
  const target = position + direction;
  if (target < 0 || target >= items.length) return items;
  const result = [...items];
  [result[position], result[target]] = [result[target], result[position]];
  return result;
}

function same(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function BaseViewEditor({ root, path, view, close, finish }: {
  root: string;
  path: string;
  view: number | null;
  close: (reload?: boolean) => void;
  finish: (view: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [loaded, setLoaded] = useState<BaseEditorState | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [globalFilters, setGlobalFilters] = useState<FilterDraft>({ mode: 'and', conditions: [] });
  const [formulas, setFormulas] = useState<Array<{ name: string; expr: string }>>([]);
  const [aliases, setAliases] = useState<Record<string, string | null>>({});
  const [columnToAdd, setColumnToAdd] = useState('');
  const [preview, setPreview] = useState<BaseResult | null>(null);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    let mounted = true;
    void hostPlatform.bases.readBaseEditor(root, path, view).then((state) => {
      if (mounted) {
        setLoaded(state);
        setDraft(draftFor(state.fields));
        setGlobalFilters(filterDraftFor(state.globalFilters));
        setFormulas(Object.entries(state.formulas).map(([name, expr]) => ({ name, expr })));
      }
    }, (reason: unknown) => {
      if (mounted) setError(reason instanceof Error ? reason.message : '无法读取配置。');
    });
    return () => { mounted = false; node.close(); };
  }, [root, path, view]);

  function update<T extends keyof Draft>(key: T, value: Draft[T]) {
    setDraft((current) => current && { ...current, [key]: value });
    setPreview(null);
    if (!conflict) setError('');
  }

  async function submit(save: boolean) {
    if (!loaded || !draft || pending || conflict) return;
    setPending(true);
    setPreview(null);
    setError('');
    try {
      const previous = draftFor(loaded.fields);
      const change: BaseViewPatch = {};
      if (!loaded.locked.name && (view === null || draft.name !== previous.name)) change.name = draft.name;
      if (!loaded.locked.type && (view === null || draft.type !== previous.type)) change.type = draft.type;
      if (!loaded.locked.order && !same(draft.order, previous.order)) change.order = draft.order;
      if (!loaded.locked.sort && !same(draft.sort, previous.sort)) change.sort = draft.sort;
      if (!loaded.locked.filters && !same(draft.filters, previous.filters)) change.filters = serializeFilters(draft.filters);
      if (!loaded.locked.groupBy && !same(draft.groupBy, previous.groupBy)) change.groupBy = draft.groupBy;
      if (!loaded.locked.summaries && !same(draft.summaries, previous.summaries)) change.summaries = draft.summaries;
      if (!loaded.locked.image && draft.image !== previous.image) change.image = draft.image;
      if (!loaded.locked.limit && draft.limit !== previous.limit) change.limit = draft.limit.trim() ? Number(draft.limit) : null;

      const prevGlobal = filterDraftFor(loaded.globalFilters);
      if (!loaded.locked.globalFilters && !same(globalFilters, prevGlobal)) {
        const serialized = serializeFilters(globalFilters);
        change.globalFilters = serialized.conditions.length ? serialized : null;
      }

      if (!loaded.locked.formulas) {
        const nextMap: Record<string, string> = {};
        for (const item of formulas) {
          const name = item.name.trim();
          const expr = item.expr.trim();
          if (!name && !expr) continue;
          if (!name || !expr) throw new Error('请填写完整的公式名称和表达式。');
          nextMap[name] = expr;
        }
        if (!same(nextMap, loaded.formulas)) {
          const patchFormulas: Record<string, string | null> = {};
          for (const key of Object.keys(loaded.formulas)) {
            if (!Object.hasOwn(nextMap, key)) patchFormulas[key] = null;
          }
          for (const [key, expr] of Object.entries(nextMap)) {
            if (loaded.formulas[key] !== expr) patchFormulas[key] = expr;
          }
          change.formulas = patchFormulas;
        }
      }

      const rename = loaded.options.flatMap((item): Array<{ property: string; label: string | null }> => {
        if (!Object.hasOwn(aliases, item.property)) return [];
        const label = aliases[item.property];
        if (label === null) return item.alias ? [{ property: item.property, label: null }] : [];
        return draft.order.includes(item.property) && label.trim() !== item.alias
          ? [{ property: item.property, label }] : [];
      });
      if (rename.length) change.aliases = rename;

      const request = { root, path, view, revision: loaded.revision, change };
      const response = save ? await hostPlatform.bases.saveBaseEdit(request) : await hostPlatform.bases.previewBaseEdit(request);
      if (!response.ok) {
        setConflict(true);
        setError('磁盘上的数据库配置已变化。当前草稿仍在，可复制需要保留的内容，再重新读取。');
      } else if (save) finish(response.result.selected);
      else setPreview(response.result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法应用配置。');
    } finally {
      setPending(false);
    }
  }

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
  const optionNodes = options.map((item) => <option key={item.property} value={item.property}>{optionText(item)}</option>);
  const addable = options.filter((item) => !draft?.order.includes(item.property));
  const nextColumn = addable.some((item) => item.property === columnToAdd) ? columnToAdd : addable[0]?.property ?? '';

  function renderFilterEditor(
    prefix: string,
    filter: FilterDraft,
    onChange: (next: FilterDraft) => void,
  ) {
    const setCondition = (position: number, next: Condition) => {
      onChange({ ...filter, conditions: filter.conditions.map((condition, index) => position === index ? next : condition) });
    };
    return <>
      <select aria-label={prefix + '筛选条件组合'} value={filter.mode}
        onChange={(event) => onChange({ ...filter, mode: event.target.value as BaseFilter['mode'] })}>
        <option value="and">全部满足</option><option value="or">任一满足</option><option value="not">均不满足</option>
      </select>
      {filter.conditions.map((condition, position) => <div className="base-editor-row" key={position}>
        {'folder' in condition ? <input aria-label={prefix + '筛选目录 ' + (position + 1)} placeholder="笔记库相对目录" maxLength={240}
          value={condition.folder} onChange={(event) => setCondition(position, { folder: event.target.value })} />
          : 'tag' in condition ? <input aria-label={prefix + '筛选标签 ' + (position + 1)} placeholder="标签名（无需 #）" maxLength={120}
            value={condition.tag} onChange={(event) => setCondition(position, { tag: event.target.value })} />
          : 'link' in condition ? <input aria-label={prefix + '筛选链接 ' + (position + 1)} placeholder="链接目标笔记名" maxLength={240}
            value={condition.link} onChange={(event) => setCondition(position, { link: event.target.value })} />
          : <>
            <select aria-label={prefix + '筛选字段 ' + (position + 1)} value={condition.property}
              onChange={(event) => setCondition(position, { ...condition, property: event.target.value })}>{optionNodes}</select>
            <select aria-label={prefix + '比较条件 ' + (position + 1)} value={condition.operator}
              onChange={(event) => setCondition(position, { ...condition, operator: event.target.value as BaseComparison })}>
              {operators.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
            <select aria-label={prefix + '筛选值类型 ' + (position + 1)} value={condition.kind}
              onChange={(event) => {
                const kind = event.target.value as ValueKind;
                setCondition(position, { ...condition, kind, input: kind === 'boolean' ? 'true' : '' });
              }}>
              <option value="string">文本/日期</option><option value="number">数字</option>
              <option value="boolean">是／否</option><option value="null">空值</option>
            </select>
            {condition.kind === 'boolean' ? <select aria-label={prefix + '筛选值 ' + (position + 1)} value={condition.input}
              onChange={(event) => setCondition(position, { ...condition, input: event.target.value })}>
              <option value="true">是</option><option value="false">否</option>
            </select> : condition.kind !== 'null' && <input aria-label={prefix + '筛选值 ' + (position + 1)} value={condition.input}
              type={condition.kind === 'number' ? 'number' : 'text'} step="any" maxLength={300}
              onChange={(event) => setCondition(position, { ...condition, input: event.target.value })} />}
          </>}
        <button type="button" className="icon-button" aria-label={'移除' + prefix + '条件 ' + (position + 1)}
          onClick={() => onChange({ ...filter, conditions: filter.conditions.filter((_item, index) => index !== position) })}>
          <X size={14} />
        </button>
      </div>)}
      <div className="base-editor-row">
        <button type="button" className="button" disabled={filter.conditions.length >= 20}
          onClick={() => onChange({ ...filter, conditions: [...filter.conditions, { folder: '' }] })}>添加{prefix}目录条件</button>
        <button type="button" className="button" disabled={filter.conditions.length >= 20}
          onClick={() => onChange({ ...filter, conditions: [...filter.conditions, { tag: '' }] })}>添加{prefix}标签条件</button>
        <button type="button" className="button" disabled={filter.conditions.length >= 20}
          onClick={() => onChange({ ...filter, conditions: [...filter.conditions, { link: '' }] })}>添加{prefix}链接条件</button>
        <button type="button" className="button" disabled={filter.conditions.length >= 20} onClick={() => onChange({
          ...filter, conditions: [...filter.conditions, { property: 'file.name', operator: '==', kind: 'string', input: '' }],
        })}>添加{prefix}属性条件</button>
      </div>
    </>;
  }

  return <dialog ref={dialog} className="modal base-editor" aria-modal="true" aria-labelledby="base-edit-title"
    onCancel={(event) => { event.preventDefault(); if (!pending) close(); }}>
    <form onSubmit={(event) => { event.preventDefault(); void submit(true); }}>
      <div className="file-action-heading">
        <h2 id="base-edit-title">{view === null ? '新增表格视图' : '配置视图'}</h2>
        <button type="button" className="icon-button" aria-label="关闭配置" disabled={pending} onClick={() => close()}><X size={16} /></button>
      </div>
      {!draft && !error && <p role="status">正在读取视图配置…</p>}
      {loaded && draft && <div className="base-editor-content">
        <fieldset disabled={pending || !!loaded.locked.name}>
          <label htmlFor="base-view-name">视图名称</label>
          <input id="base-view-name" autoFocus={!loaded.locked.name} value={draft.name} maxLength={120}
            onChange={(event) => update('name', event.target.value)} />
          {loaded.locked.name && <p>{loaded.locked.name}</p>}
        </fieldset>

        <fieldset disabled={pending || !!loaded.locked.type}>
          <label htmlFor="base-view-type">视图布局</label>
          <select id="base-view-type" value={draft.type} onChange={(event) => update('type', event.target.value as BaseViewType)}>
            <option value="table">表格视图</option>
            <option value="cards">卡片视图</option>
          </select>
          {draft.type === 'cards' && !loaded.locked.image && <div className="base-editor-row">
            <label htmlFor="base-card-image">封面图属性</label>
            <select id="base-card-image" value={draft.image ?? ''}
              onChange={(event) => update('image', event.target.value || null)}>
              <option value="">无封面图</option>
              {optionNodes}
            </select>
          </div>}
        </fieldset>

        <fieldset disabled={pending || !!loaded.locked.order}>
          <legend>显示列、别名与汇总</legend>
          {loaded.locked.order && <p>{loaded.locked.order}</p>}
          {draft.order.map((property, position) => {
            const item = options.find((entry) => entry.property === property);
            const label = item ? optionText(item) : property;
            const currentAlias = Object.hasOwn(aliases, property) ? (aliases[property] ?? '') : (item?.alias ?? '');
            const hasSavedAlias = !!item?.alias && aliases[property] !== null;
            return <div className="base-editor-row" key={position}>
              <span title={property}>{label}</span>
              {item && <div className="base-editor-alias">
                <input aria-label={label + '的列别名'} placeholder="列别名" maxLength={120}
                  value={currentAlias} disabled={!item.aliasEditable}
                  onChange={(event) => {
                    setAliases({ ...aliases, [property]: event.target.value });
                    setPreview(null);
                    if (!conflict) setError('');
                  }} />
                {hasSavedAlias && item.aliasEditable && <button type="button" className="icon-button"
                  title={item.usedBy.length ? '移除别名（影响视图：' + item.usedBy.join('、') + '）' : '移除列别名'}
                  aria-label={'移除列别名 ' + label}
                  onClick={() => {
                    setAliases({ ...aliases, [property]: null });
                    setPreview(null);
                  }}><Trash2 size={13} /></button>}
                {item.usedBy.length > 0 && <small>共享视图 · {item.usedBy.join('、')}</small>}
              </div>}
              {!loaded.locked.summaries && draft.type === 'table' && <select aria-label={label + '的汇总方式'}
                value={draft.summaries[property] ?? ''}
                onChange={(event) => {
                  const next = { ...draft.summaries };
                  const val = event.target.value as BaseSummaryKind | '';
                  if (val) next[property] = val;
                  else delete next[property];
                  update('summaries', next);
                }}>
                {summaryOptions.map(([val, text]) => <option key={val} value={val}>{text}</option>)}
              </select>}
              <button type="button" className="icon-button" aria-label={'上移列 ' + label} disabled={position === 0}
                onClick={() => update('order', move(draft.order, position, -1))}><ArrowUp size={14} /></button>
              <button type="button" className="icon-button" aria-label={'下移列 ' + label} disabled={position === draft.order.length - 1}
                onClick={() => update('order', move(draft.order, position, 1))}><ArrowDown size={14} /></button>
              <button type="button" className="icon-button" aria-label={'移除列 ' + label}
                onClick={() => update('order', draft.order.filter((_item, index) => index !== position))}><X size={14} /></button>
            </div>;
          })}
          <div className="base-editor-row">
            <select aria-label="可添加的列" value={nextColumn} disabled={!nextColumn} onChange={(event) => setColumnToAdd(event.target.value)}>
              {addable.map((item) => <option key={item.property} value={item.property}>{optionText(item)}</option>)}
            </select>
            <button type="button" className="button" disabled={!nextColumn || draft.order.length >= 100}
              onClick={() => update('order', [...draft.order, nextColumn])}><Plus size={14} />添加列</button>
          </div>
          <p>列别名在此数据库的视图之间共享；移除共享别名会同时影响上述视图。</p>
        </fieldset>

        <fieldset disabled={pending || !!loaded.locked.groupBy}>
          <legend>分组</legend>
          {loaded.locked.groupBy ? <p>{loaded.locked.groupBy}</p> : <div className="base-editor-row">
            <select aria-label="分组字段" value={draft.groupBy?.property ?? ''}
              onChange={(event) => {
                const property = event.target.value;
                update('groupBy', property ? { property, direction: draft.groupBy?.direction ?? 'ASC' } : null);
              }}>
              <option value="">不分组</option>
              {groupableOptions.map((item) => <option key={item.property} value={item.property}>{optionText(item)}</option>)}
            </select>
            {draft.groupBy && <select aria-label="分组顺序" value={draft.groupBy.direction}
              onChange={(event) => update('groupBy', { ...draft.groupBy!, direction: event.target.value as 'ASC' | 'DESC' })}>
              <option value="ASC">升序</option><option value="DESC">降序</option>
            </select>}
          </div>}
          <p>按单个属性分组，空值归入末尾的「未设置」组，计数按当前展示行数统计。</p>
        </fieldset>

        <fieldset disabled={pending || !!loaded.locked.filters}>
          <legend>视图筛选条件</legend>
          {loaded.globalFilter && <p>此数据库的全局筛选会与视图筛选同时生效。</p>}
          {loaded.locked.filters ? <p>{loaded.locked.filters}</p>
            : renderFilterEditor('', draft.filters, (next) => update('filters', next))}
        </fieldset>

        <fieldset disabled={pending || !!loaded.locked.globalFilters}>
          <legend>文件级全局筛选（影响本文件所有视图）</legend>
          {loaded.locked.globalFilters ? <p>{loaded.locked.globalFilters}</p>
            : renderFilterEditor('全局', globalFilters, (next) => { setGlobalFilters(next); setPreview(null); })}
        </fieldset>

        <fieldset disabled={pending || !!loaded.locked.sort}>
          <legend>排序</legend>
          {loaded.locked.sort && <p>{loaded.locked.sort}</p>}
          {draft.sort.map((item, position) => <div className="base-editor-row" key={position}>
            <select aria-label={'排序字段 ' + (position + 1)} value={item.property}
              onChange={(event) => update('sort', draft.sort.map((part, index) => index === position ? { ...part, property: event.target.value } : part))}>
              {optionNodes}
            </select>
            <select aria-label={'排序方向 ' + (position + 1)} value={item.direction}
              onChange={(event) => update('sort', draft.sort.map((part, index) => index === position
                ? { ...part, direction: event.target.value as 'ASC' | 'DESC' } : part))}>
              <option value="ASC">升序</option><option value="DESC">降序</option>
            </select>
            <button type="button" className="icon-button" aria-label={'提高排序优先级 ' + (position + 1)} disabled={position === 0}
              onClick={() => update('sort', move(draft.sort, position, -1))}><ArrowUp size={14} /></button>
            <button type="button" className="icon-button" aria-label={'降低排序优先级 ' + (position + 1)} disabled={position === draft.sort.length - 1}
              onClick={() => update('sort', move(draft.sort, position, 1))}><ArrowDown size={14} /></button>
            <button type="button" className="icon-button" aria-label={'移除排序 ' + (position + 1)}
              onClick={() => update('sort', draft.sort.filter((_part, index) => index !== position))}><X size={14} /></button>
          </div>)}
          <button type="button" className="button" disabled={draft.sort.length >= 20}
            onClick={() => update('sort', [...draft.sort, { property: 'file.name', direction: 'ASC' }])}>添加排序</button>
        </fieldset>

        <fieldset disabled={pending || !!loaded.locked.formulas}>
          <legend>公式定义（只读计算列，所有视图共享）</legend>
          {loaded.locked.formulas ? <p>{loaded.locked.formulas}</p> : <>
            {formulas.map((item, position) => <div className="base-editor-row" key={position}>
              <input aria-label={'公式名称 ' + (position + 1)} placeholder="名称（如 total）" maxLength={60}
                value={item.name} onChange={(event) => {
                  setFormulas(formulas.map((entry, idx) => idx === position ? { ...entry, name: event.target.value } : entry));
                  setPreview(null);
                }} />
              <input aria-label={'公式表达式 ' + (position + 1)} placeholder="如 note.score * 10" maxLength={1024}
                value={item.expr} onChange={(event) => {
                  setFormulas(formulas.map((entry, idx) => idx === position ? { ...entry, expr: event.target.value } : entry));
                  setPreview(null);
                }} />
              <button type="button" className="icon-button" aria-label={'删除公式 ' + (position + 1)}
                onClick={() => { setFormulas(formulas.filter((_entry, idx) => idx !== position)); setPreview(null); }}>
                <X size={14} />
              </button>
            </div>)}
            <button type="button" className="button" disabled={formulas.length >= 50}
              onClick={() => setFormulas([...formulas, { name: '', expr: '' }])}><Plus size={14} />添加公式</button>
          </>}
        </fieldset>

        <fieldset disabled={pending || !!loaded.locked.limit}>
          <label htmlFor="base-limit">最大行数</label>
          <input id="base-limit" type="number" min="0" step="1" placeholder="不限" value={draft.limit}
            onChange={(event) => update('limit', event.target.value)} />
          {loaded.locked.limit && <p>{loaded.locked.limit}</p>}
        </fieldset>
      </div>}
      {preview && <section className="base-editor-preview" aria-label="草稿预览">
        {preview.error ? <p role="alert">{preview.error}</p> : <>
          <p role="status">共 {preview.rows.length} 条笔记{preview.groups ? `，分 ${preview.groups.length} 组` : ''}
            {preview.rows.length > previewRows ? '，预览前 ' + previewRows + ' 条' : ''}</p>
          {!!preview.rows.length && <div className="properties-scroll base-scroll">
            {preview.viewType === 'cards'
              ? <BaseCards result={preview} visible={previewRows} />
              : <BaseTable result={preview} visible={previewRows} />}
          </div>}
        </>}
      </section>}
      {error && <p role="alert" className="modal-error">{error}</p>}
      <div className="modal-actions">
        {conflict && <button type="button" className="button" onClick={() => close(true)}>放弃草稿并重新读取</button>}
        <button type="button" className="button" onClick={() => close()} disabled={pending}>取消</button>
        <button type="button" className="button" disabled={!draft || pending || conflict} onClick={() => void submit(false)}>预览</button>
        <button type="submit" className="button primary" disabled={!draft || pending || conflict}>保存</button>
      </div>
    </form>
  </dialog>;
}
