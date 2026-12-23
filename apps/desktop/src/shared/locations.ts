export type Bounds = { x: number; y: number; width: number; height: number };
export function fitBounds(source: Partial<Bounds> | null, areas: Bounds[], main = true): Bounds {
  const defaults = main ? [1320, 850, 820, 540] : [920, 720, 480, 360];
  const [w, h, minW, minH] = defaults;
  const screen =
    areas.find(
      (a) =>
        source &&
        source.x! >= a.x &&
        source.x! < a.x + a.width &&
        source.y! >= a.y &&
        source.y! < a.y + a.height,
    ) ?? areas[0];
  const clamp = (n: unknown, min: number, max: number, alt: number) =>
    Math.min(
      max,
      Math.max(min, typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : Math.round(alt)),
    );
  const width = clamp(source?.width, minW, screen.width, w),
    height = clamp(source?.height, minH, screen.height, h);
  return {
    width,
    height,
    x: clamp(source?.x, screen.x, screen.x + screen.width - width, screen.x + (screen.width - width) / 2),
    y: clamp(source?.y, screen.y, screen.y + screen.height - height, screen.y + (screen.height - height) / 2),
  };
}

export function shortTitle(path: string, files: string[]) {
  const title = (p: string) =>
    p
      .split('/')
      .at(-1)!
      .replace(/\.(md|base|canvas)$/i, '');
  const same = files.filter((p) => p !== path && title(p).toLowerCase() === title(path).toLowerCase());
  if (!same.length) return title(path);
  const parts = path.split('/').slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const hint = parts.slice(-i).join('/');
    if (!same.some((p) => p.split('/').slice(0, -1).slice(-i).join('/') === hint))
      return title(path) + ' · ' + hint;
  }
  return '/' + path;
}
export type Stop = { path: string; line: number };
export type Route = { prior: Stop[]; next: Stop[] };
export function jump(
  route: Route,
  current: Stop | undefined,
  action: 'next' | 'prior',
  valid: (p: string) => boolean,
) {
  const other = action === 'next' ? 'prior' : 'next';
  const copy = { prior: route.prior.slice(), next: route.next.slice() };
  let place: Stop | undefined;
  while ((place = copy[action].pop()))
    if (valid(place.path)) {
      if (current) copy[other].push(current);
      break;
    }
  return { route: copy, place };
}
