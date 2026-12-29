export const locales = ['zh-CN', 'zh-TW', 'en-US'] as const;
export type Locale = (typeof locales)[number];
export type Preference = Locale | 'system';

export function preference(value: unknown, legacy: boolean): Preference {
  if (value === 'system' || locales.some(language => language === value)) return value as Preference;
  return legacy ? 'zh-CN' : 'system';
}

// An explicit script wins over the region, e.g. zh-Hant-SG and zh-Hans-HK.
export function resolveLocale(choice: Preference, system: string): Locale {
  if (choice !== 'system') return choice;
  const [base, ...parts] = system.toLowerCase().split(/[-_]/);
  if (base !== 'zh') return 'en-US';
  if (parts.includes('hans')) return 'zh-CN';
  return parts.some(part => ['hant', 'hk', 'mo', 'tw'].includes(part)) ? 'zh-TW' : 'zh-CN';
}
