import type {Locale} from './detection.ts';

// One request per language. Vite groups the feature dictionaries in each barrel.
// Chinese is also the offline fallback and the lookup table for versioned labels.
export const loaders = {
  'zh-CN': () => import('./locales/zh-CN/index.ts'),
  'zh-TW': () => import('./locales/zh-TW/index.ts'),
  'en-US': () => import('./locales/en-US/index.ts'),
} satisfies Record<Locale, () => Promise<unknown>>;
export type Catalog = typeof import('./locales/zh-CN/index.ts').default;
export type MessageKey = { [K in keyof Catalog]: `${K & string}.${keyof Catalog[K] & string}` }[keyof Catalog];
