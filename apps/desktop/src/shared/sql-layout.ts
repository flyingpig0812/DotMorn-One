import { format } from 'sql-formatter';
import { dialects, sqlTokens } from './writing.ts';
export function sqlLayout(input: string, language: string) {
  if (!Object.hasOwn(dialects, language)) throw Error('请先选择受支持的 SQL 方言');
  const before = sqlTokens(input);
  let result = '';
  try {
    result = format(input, { language: dialects[language], tabWidth: 2, keywordCase: 'preserve' });
  } catch {
    throw Error('无法可靠识别此方言，请核对语言或缩小选区');
  }
  if (JSON.stringify(before) !== JSON.stringify(sqlTokens(result)))
    throw Error('存在可能改变语义的调整，保留原文');
  return result;
}
