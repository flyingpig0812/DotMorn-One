import type { Locale } from './detection.ts';

let current: Locale = 'zh-CN';
export function setFormatLocale(locale: Locale) { current = locale; }
export const displayLocale = () => current;
export const number = (n: number) => n.toLocaleString(current);
export const weekday = (index: number, width: 'long' | 'short' | 'narrow' = 'short') =>
  new Intl.DateTimeFormat(current, {weekday: width}).format(new Date(2024, 0, 7 + index));
export const month = (index: number, width: 'long' | 'short' = 'short') =>
  new Intl.DateTimeFormat(current, {month: width}).format(new Date(2024, index, 1));
