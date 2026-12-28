export const tableActions = [
  '向上插入行',
  '向下插入行',
  '删除当前行',
  '向左插入列',
  '向右插入列',
  '删除当前列',
  '列左对齐',
  '列居中',
  '列右对齐',
] as const;
export type TableAction = (typeof tableActions)[number] | 'next' | 'prev';
