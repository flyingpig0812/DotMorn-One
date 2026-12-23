import type { NotePropertyValue } from './contracts.ts';

export const baseFileLimit = 256 * 1024;

export type BaseViewType = 'table' | 'cards';
export type BaseSummaryKind = 'count' | 'sum' | 'avg' | 'min' | 'max';

export type BaseColumn = {
  property: string;
  label: string;
  field: string | null;
  formula?: boolean;
};

export type BaseRow = {
  path: string;
  title: string;
  cells: (NotePropertyValue | null)[];
  readOnlyCells?: number[];
  cellErrors?: Record<number, string>;
  image?: string | null;
};

export type BaseGroup = {
  key: string;
  label: string;
  count: number;
  empty?: boolean;
  rows: BaseRow[];
  summaries?: Record<number, string>;
};

export type BaseResult = {
  views: { name: string; type: string }[];
  selected: number;
  viewType: BaseViewType;
  columns: BaseColumn[];
  rows: BaseRow[];
  groups?: BaseGroup[];
  summaries?: Record<number, string>;
  imageField?: string | null;
  warnings: string[];
  error: string | null;
};

export type BaseComparison = '==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains' | '!contains';
export type BaseCondition =
  | { folder: string }
  | { tag: string }
  | { link: string }
  | { property: string; operator: BaseComparison; value: string | number | boolean | null };

export type BaseFilter = {
  mode: 'and' | 'or' | 'not';
  conditions: BaseCondition[];
};

export type BaseSort = { property: string; direction: 'ASC' | 'DESC' };
export type BaseGroupBy = { property: string; direction: 'ASC' | 'DESC' };

export type BaseViewFields = {
  name: string;
  type: BaseViewType;
  order: string[];
  filters: BaseFilter;
  sort: BaseSort[];
  groupBy: BaseGroupBy | null;
  summaries: Record<string, BaseSummaryKind>;
  image: string | null;
  limit: number | null;
};

export type BaseViewPatch = Partial<BaseViewFields> & {
  aliases?: { property: string; label: string | null }[];
  globalFilters?: BaseFilter | null;
  formulas?: Record<string, string | null>;
};

export type BaseEditorState = {
  revision: string;
  fields: BaseViewFields;
  locked: Partial<Record<keyof BaseViewFields | 'globalFilters' | 'formulas', string>>;
  options: {
    property: string;
    label: string;
    alias: string;
    usedBy: string[];
    aliasEditable: boolean;
    groupable: boolean;
    formula?: boolean;
  }[];
  globalFilter: boolean;
  globalFilters: BaseFilter;
  formulas: Record<string, string>;
};

export type BaseEditorRequest = {
  root: string;
  path: string;
  view: number | null;
  revision: string;
  change: BaseViewPatch;
};

export type BaseViewAction =
  | { kind: 'duplicate'; view: number }
  | { kind: 'delete'; view: number }
  | { kind: 'move'; view: number; direction: 'up' | 'down' };

export type BaseManageRequest = {
  root: string;
  path: string;
  revision: string;
  action: BaseViewAction;
};

export type BaseEditorResult = { ok: false } | { ok: true; result: BaseResult };
