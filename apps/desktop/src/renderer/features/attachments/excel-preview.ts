export const pageSize = 100;
const pad = (n: number) => String(n).padStart(2, '0');

// Excel serials are local calendar values. Compute their calendar fields in UTC
// so previewing a workbook in a different timezone cannot shift the displayed day.
function datePart(days: number, date1904: boolean) {
  if (!date1904 && days === 60) return '1900-02-29'; // Excel's compatibility leap day.
  const offset = date1904 ? 24107 : days < 60 ? 25568 : 25569;
  return new Date((days - offset) * 86400000).toISOString().slice(0, 10);
}

export function numberFormat(id: number, custom: string | undefined, date1904: boolean) {
  if (id === 9 || id === 10) return (value: number) => (value * 100).toFixed(id === 9 ? 0 : 2) + '%';
  // Read the positive format section only. Ignore literal text, locales and colors.
  const code = (custom ?? '').split(';', 1)[0].replace(/"[^"]*"|\\.|_.|\*.|\[(?!h+\])[^\]]*\]/gi, '');
  const date = (id >= 14 && id <= 17) || id === 22 || /[yd]/i.test(code);
  const time = (id >= 18 && id <= 22) || id === 46 || /[hs]/i.test(code);
  if (!date && !time) return;
  const seconds = [19, 21, 46].includes(id) || /s/i.test(code);
  const twelveHour = id === 18 || id === 19 || /am\/pm/i.test(code);
  const duration = id === 46 || /\[h+\]/i.test(code);
  return (value: number) => {
    if (value < 0 || value >= (date1904 ? 2957004 : 2958466)) return String(value);
    if (!time) return datePart(Math.floor(value), date1904);
    const total = Math.round(value * 86400);
    const hours = Math.floor(total / 3600) % 24;
    const hour = duration ? Math.floor(total / 3600) : twelveHour ? hours % 12 || 12 : hours;
    const clock = pad(hour) + ':' + pad(Math.floor(total / 60) % 60)
      + (seconds ? ':' + pad(total % 60) : '')
      + (twelveHour ? (hours < 12 ? ' AM' : ' PM') : '');
    return date ? datePart(Math.floor(total / 86400), date1904) + ' ' + clock : clock;
  };
}

type Merge = { top: number; left: number; bottom: number; width: number };
export type Merges = Map<number, Merge>;

// Keep the original anchor for every covered cell, also for rows omitted by
// the writer because they are entirely blank apart from a merged region.
export function addMerge(spans: Merges, rows: string[][], top: number, left: number, bottom: number, right: number) {
  const width = right - left + 1;
  const area = (bottom - top + 1) * width;
  if (![top, left, bottom, right].every(Number.isInteger) || top < 0 || left < 0 || bottom < top ||
      width < 1 || bottom >= 10000 || right >= 256 || area > 2000 || spans.size + area > 30000) return;
  const merge = { top, left, bottom, width };
  for (let y = top; y <= bottom; y++) {
    const row = rows[y] ??= [];
    row.length = Math.max(row.length, right + 1);
    for (let x = left; x <= right; x++) spans.set(y * 256 + x, merge);
  }
}

export function pageCell(rows: string[][], spans: Merges | undefined, y: number, x: number, filtered: boolean) {
  const merge = spans?.get(y * 256 + x);
  if (!merge) return { value: rows[y][x] ?? '', rowSpan: 1, colSpan: 1 };
  const pageTop = Math.floor(y / pageSize) * pageSize;
  if (x !== merge.left || (!filtered && y !== Math.max(merge.top, pageTop))) return null;
  return {
    value: rows[merge.top][merge.left] ?? '',
    rowSpan: filtered ? 1 : Math.min(merge.bottom + 1, pageTop + pageSize) - y,
    colSpan: merge.width,
  };
}
