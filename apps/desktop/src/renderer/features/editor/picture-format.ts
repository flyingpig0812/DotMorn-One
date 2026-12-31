/** Layout preferences affect rendering only. Saving image overrides is a separate editor action. */
export const placements = ['auto', 'left', 'center', 'right', 'full', 'image-left', 'image-right'] as const;
export type Placement = (typeof placements)[number];
export const densities = ['compact', 'standard', 'relaxed'] as const;
export const layoutDefaults = {
  smartImages: true,
  imageMax: 640,
  imagePlacement: 'auto' as Placement,
  imageColumns: true,
  imageShare: 40,
  stackImages: true,
  showCaptions: true,
  listLevels: true,
  paragraphSpacing: 'standard' as (typeof densities)[number],
  compatibleLists: true,
};
export type LayoutOptions = typeof layoutDefaults;
export type Picture = {
  width?: number;
  percent?: boolean;
  placement?: Placement;
  share?: number;
  caption?: string;
};
export type Pair = {
  start: number;
  end: number;
  side: 'image-left' | 'image-right';
  share: number;
  auto: boolean;
};

function bounded(v: unknown, min: number, max: number, fallback: number) {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback;
}

export function normalizeLayout(value: Partial<LayoutOptions>): LayoutOptions {
  const { imageMax, imagePlacement, imageShare, paragraphSpacing } = value;
  const result = { ...layoutDefaults };
  for (const key of [
    'smartImages',
    'imageColumns',
    'stackImages',
    'showCaptions',
    'listLevels',
    'compatibleLists',
  ] as const) {
    if (typeof value[key] === 'boolean') result[key] = value[key];
  }
  result.imageMax = bounded(imageMax, 160, 4096, result.imageMax);
  result.imageShare = bounded(imageShare, 25, 60, result.imageShare);
  if (imagePlacement && placements.includes(imagePlacement)) result.imagePlacement = imagePlacement;
  if (paragraphSpacing && densities.includes(paragraphSpacing)) result.paragraphSpacing = paragraphSpacing;
  return result;
}

// Keep reading older width/align comments. Never consume arbitrary HTML or unrecognized attributes.
const pictureComment =
  /^[ \t]?<!-- mynode-width=(\d{1,5})(%)?(?: align=(left|center|right))?(?: layout=(inherit|auto|full|right|image-left|image-right))?(?: share=(\d{2}))?(?: caption=([^\s<>]{0,3000}))? -->/;
export function readPicture(suffix: string): { raw: string; picture: Picture } {
  const match = pictureComment.exec(suffix);
  const empty = { raw: '', picture: {} as Picture };
  if (!match) return empty;
  const [raw, number, unit, align, layout, share, encoded] = match;
  const width = Number(number);
  if (width > (unit ? 100 : 8192) || (share && !bounded(+share, 25, 60, 0))) return empty;
  let caption: string | undefined;
  try {
    if (encoded !== undefined) caption = decodeURIComponent(encoded);
  } catch {
    return empty;
  }
  if (caption && (caption.length > 240 || /[\u0000-\u001f]/.test(caption))) return empty;
  return {
    raw,
    picture: {
      width: width || undefined,
      percent: !!unit,
      placement: layout === 'inherit' ? undefined : ((layout || align || 'left') as Placement),
      share: share ? Number(share) : undefined,
      caption,
    },
  };
}

export function pictureTag(picture: Picture): string {
  const { width, percent, placement = 'inherit', share, caption } = picture;
  const size = bounded(width, 1, percent ? 100 : 8192, 0);
  if (!size && placement === 'inherit' && !share && caption === undefined) return '';
  const mode =
    placement === 'left'
      ? ''
      : placement === 'center' || (placement === 'right' && size > 0)
        ? ' align=' + placement
        : ' layout=' + placement;
  // Escaping hyphens as well keeps a user caption from closing the Markdown comment.
  const label =
    caption === undefined
      ? ''
      : ' caption=' +
        encodeURIComponent(
          caption
            .trim()
            .slice(0, 240)
            .replace(/[\ud800-\udfff]/gu, '\ufffd'),
        ).replaceAll('-', '%2D');
  return (
    '<!-- mynode-width=' +
    size +
    (size && percent ? '%' : '') +
    mode +
    (share ? ' share=' + bounded(share, 25, 60, 40) : '') +
    label +
    ' -->'
  );
}

export function pictureStyle(picture: Picture, o: LayoutOptions, wide: boolean) {
  const mode = picture.placement ?? o.imagePlacement;
  const size = picture.width ? picture.width + (picture.percent ? '%' : 'px') : undefined;
  return {
    width: size ?? (mode === 'full' ? '100%' : 'fit-content'),
    maxWidth: size || !o.smartImages || mode === 'full' || wide ? '100%' : 'min(100%, ' + o.imageMax + 'px)',
    marginInline:
      mode === 'center' || mode === 'auto' || mode === 'image-left' || mode === 'image-right'
        ? 'auto'
        : mode === 'right'
          ? 'auto 0'
          : '0 auto',
  };
}
export const wideImage = (w: number, h: number) => h > 0 && w / h >= 3.2;
