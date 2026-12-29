import {boot} from '../platform/boot.ts';
import {messagePatterns} from './messages.ts';
import {createInstance} from 'i18next';
import {initReactI18next} from 'react-i18next';
import {loaders, type Catalog, type MessageKey} from './config.ts';
import {preference, resolveLocale, type Preference, type Locale} from './detection.ts';
import {displayLocale, setFormatLocale} from './format.ts';
import {readLocal, writeLocal} from '../renderer/lib/local.ts';
import {reportLocale} from '../platform/locale.ts';

const i18n = createInstance();
const labels = new Map<string, MessageKey>();
let selected: Preference = 'system';
let saved: Preference = 'system';
let revision = 0;
let matchService = messagePatterns({});
const systemLanguage = () => boot?.testLocale || navigator.language || 'en-US';
export const selectedLanguage = () => selected;

function registerLabels(zh: Catalog) {
  for (const [ns, entries] of Object.entries(zh))
    for (const [key, label] of Object.entries(entries))
      if (!labels.has(label)) labels.set(label, `${ns}.${key}` as MessageKey);
}

export function tr(key: MessageKey, values?: Record<string, string | number>): string {
  return i18n.t(key, values ?? {});
}

// Only pass built-in labels from metadata tables. Never pass note text or file names.
export function uiLabel(original: string): string {
  if (displayLocale() === 'zh-CN' || !original) return original;
  const label = original.trim();
  const key = labels.get(label);
  return key ? original.replace(label, () => tr(key)) : original;
}

function apply(locale: Locale) {
  document.documentElement.lang = locale;
  setFormatLocale(locale);
  void reportLocale(locale);
}

export async function initLanguage() {
  const legacy = readLocal('pre-0.36', false);
  saved = selected = preference(readLocal('displayLanguage', ''), legacy);
  const locale = resolveLocale(saved, systemLanguage());
  const [base, active] = await Promise.all([loaders['zh-CN'](), loaders[locale]().catch(() => null)]);
  registerLabels(base.default);
  matchService = messagePatterns(base.default.service);
  const first = active ? locale : 'zh-CN';
  apply(first);
  await i18n.use(initReactI18next).init({
    lng: first, fallbackLng: 'zh-CN', load: 'currentOnly', initAsync: false,
    resources: { 'zh-CN': {translation: base.default}, [first]: {translation: active?.default ?? base.default} },
    interpolation: {escapeValue: false}, returnEmptyString: false,
  });
  // Record the initial choice before initDisplay marks a fresh profile as configured.
  if (!readLocal('displayLanguage', '')) writeLocal('displayLanguage', saved);
  window.addEventListener('languagechange', () => {
    if (selected === 'system') void previewLanguage('system');
  });
}

let pending: Promise<void> = Promise.resolve();
export function previewLanguage(choice: Preference) {
  const ticket = ++revision;
  selected = choice;
  const locale = resolveLocale(choice, systemLanguage());
  pending = (async () => {
    if (!i18n.hasResourceBundle(locale, 'translation')) {
      const resource = await loaders[locale]();
      if (revision !== ticket) return;
      i18n.addResourceBundle(locale, 'translation', resource.default);
    }
    if (revision !== ticket || displayLocale() === locale) return;
    apply(locale);
    await i18n.changeLanguage(locale);
  })();
  return pending;
}
export async function saveLanguage() {
  await pending;
  if (!writeLocal('displayLanguage', selected)) throw Error('Language preference could not be saved');
  saved = selected;
}
export function cancelLanguage() { return previewLanguage(saved); }

// Only for application-generated status strings. User text (notes, paths, names)
// must be rendered separately, unchanged.
export function uiMessage<T>(value: T): T extends string ? string : T;
export function uiMessage(value: unknown): unknown {
  if (typeof value !== 'string' || displayLocale() === 'zh-CN') return value;
  const exact = uiLabel(value);
  if (exact !== value) return exact;
  const match = matchService(value);
  if (match) return tr(('service.' + match.key) as MessageKey, match.values);
  return value;
}
