import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useRef, useState } from 'react';
import type { BaseEditorState, BaseResult, BaseViewPatch } from '../../../shared/bases.ts';
import {
  FilterDraft,
  Draft,
  filterDraftFor,
  draftFor,
  serializeFilters,
  same,
  type BaseViewEditorProps,
} from './baseDraft.ts';

export function useBaseDraft(props: BaseViewEditorProps) {
  const { root, path, view, finish } = props;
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
    void hostPlatform.bases.readBaseEditor(root, path, view).then(
      (state) => {
        if (mounted) {
          setLoaded(state);
          setDraft(draftFor(state.fields));
          setGlobalFilters(filterDraftFor(state.globalFilters));
          setFormulas(Object.entries(state.formulas).map(([name, expr]) => ({ name, expr })));
        }
      },
      (reason: unknown) => {
        if (mounted) setError(reason instanceof Error ? reason.message : '无法读取配置。');
      },
    );
    return () => {
      mounted = false;
      node.close();
    };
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
      if (!loaded.locked.filters && !same(draft.filters, previous.filters))
        change.filters = serializeFilters(draft.filters);
      if (!loaded.locked.groupBy && !same(draft.groupBy, previous.groupBy)) change.groupBy = draft.groupBy;
      if (!loaded.locked.summaries && !same(draft.summaries, previous.summaries))
        change.summaries = draft.summaries;
      if (!loaded.locked.image && draft.image !== previous.image) change.image = draft.image;
      if (!loaded.locked.limit && draft.limit !== previous.limit)
        change.limit = draft.limit.trim() ? Number(draft.limit) : null;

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
          ? [{ property: item.property, label }]
          : [];
      });
      if (rename.length) change.aliases = rename;

      const request = { root, path, view, revision: loaded.revision, change };
      const response = save
        ? await hostPlatform.bases.saveBaseEdit(request)
        : await hostPlatform.bases.previewBaseEdit(request);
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
  return {
    formulas,
    loaded,
    draft,
    columnToAdd,
    dialog,
    pending,
    submit,
    error,
    update,
    globalFilters,
    setGlobalFilters,
    setPreview,
    setFormulas,
    preview,
    conflict,
    aliases,
    setAliases,
    setError,
    setColumnToAdd,
  };
}
export type BaseDraftModel = ReturnType<typeof useBaseDraft>;
