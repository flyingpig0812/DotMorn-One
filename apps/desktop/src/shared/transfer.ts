export type Format = 'import' | 'markdown' | 'html' | 'pdf' | 'print' | 'plain' | 'rich';
export type Paper = { size: 'A4' | 'Letter'; margin: number; wrap: boolean; pages: boolean };
export type TransferRequest = {
  format: Format;
  scope: string;
  selection?: string;
  paper: Paper;
  token?: string;
  include?: string[];
};
export type TransferRow = {
  path: string;
  size: number;
  hash: string;
  skip?: string;
  warnings: string[];
  attachment: boolean;
};
export type TransferResult = {
  rows: TransferRow[];
  token?: string;
  name?: string;
  html?: string;
  message?: string;
  ok?: string[];
  failed?: string[];
};
export const printDefaults: Paper = { size: 'A4', margin: 16, wrap: true, pages: true };
