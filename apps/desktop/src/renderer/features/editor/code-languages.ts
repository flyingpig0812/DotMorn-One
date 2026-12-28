import type { LanguageFn } from 'highlight.js';
import type { Root } from 'hast';

type Language = { value: string; label: string; aliases?: readonly string[] };

export const languageGroups: ReadonlyArray<{ label: string; options: readonly Language[] }> = [
  {
    label: '通用',
    options: [{ value: '', label: '纯文本', aliases: ['text', 'plaintext', 'txt', 'plain'] }],
  },
  {
    label: '数据库脚本',
    options: [
      { value: 'sql', label: '通用 SQL' },
      { value: 'mysql', label: 'MySQL' },
      { value: 'tsql', label: 'SQL Server（T-SQL）', aliases: ['sqlserver', 'mssql'] },
      { value: 'pgsql', label: 'PostgreSQL', aliases: ['postgres', 'postgresql'] },
      { value: 'sqlite', label: 'SQLite' },
      { value: 'plsql', label: 'Oracle（PL/SQL）', aliases: ['oracle'] },
    ],
  },
  {
    label: '后端与脚本',
    options: [
      { value: 'csharp', label: 'C#', aliases: ['cs', 'c#'] },
      { value: 'java', label: 'Java' },
      { value: 'python', label: 'Python', aliases: ['py'] },
      { value: 'go', label: 'Go', aliases: ['golang'] },
    ],
  },
  {
    label: '前端',
    options: [
      { value: 'javascript', label: 'JavaScript', aliases: ['js', 'jsx'] },
      { value: 'typescript', label: 'TypeScript', aliases: ['ts', 'tsx'] },
      { value: 'html', label: 'HTML' },
      { value: 'css', label: 'CSS' },
    ],
  },
  {
    label: '配置与命令',
    options: [
      { value: 'json', label: 'JSON' },
      { value: 'yaml', label: 'YAML', aliases: ['yml'] },
      { value: 'xml', label: 'XML' },
      { value: 'bash', label: 'Bash', aliases: ['sh', 'shell'] },
      { value: 'powershell', label: 'PowerShell', aliases: ['ps', 'ps1', 'pwsh'] },
    ],
  },
];

const options = languageGroups.flatMap(({ options }) => [...options]);
const keys = new Map<string, string>();
for (const option of options) {
  keys.set(option.value, option.value);
  for (const alias of option.aliases ?? []) keys.set(alias, option.value);
}
export function languageOption(info: string) {
  return keys.get(info.toLowerCase());
}

export function selectableLanguage(info: string) {
  return options.some((option) => option.value === info);
}

const highlightAliases: Record<string, string[]> = {
  sql: ['mysql', 'tsql', 'sqlserver', 'mssql', 'sqlite', 'plsql', 'oracle'],
  pgsql: ['postgres', 'postgresql'],
  csharp: ['c#', 'cs'],
  powershell: ['ps', 'ps1', 'pwsh'],
  bash: ['sh', 'shell'],
  xml: ['html'],
  javascript: ['js', 'jsx'],
  typescript: ['ts', 'tsx'],
  python: ['py'],
  go: ['golang'],
  yaml: ['yml'],
};

const plainText = ['text', 'plaintext', 'txt', 'plain'];

const canonicalMap = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(highlightAliases)) {
  canonicalMap.set(canonical, canonical);
  for (const alias of aliases) canonicalMap.set(alias, canonical);
}
for (const base of [
  'sql',
  'pgsql',
  'csharp',
  'java',
  'python',
  'go',
  'javascript',
  'typescript',
  'xml',
  'css',
  'json',
  'yaml',
  'bash',
  'powershell',
]) {
  canonicalMap.set(base, base);
}

const loaders: Record<string, () => Promise<{ default: LanguageFn }>> = {
  sql: () => import('highlight.js/lib/languages/sql'),
  pgsql: () => import('highlight.js/lib/languages/pgsql'),
  csharp: () => import('highlight.js/lib/languages/csharp'),
  java: () => import('highlight.js/lib/languages/java'),
  python: () => import('highlight.js/lib/languages/python'),
  go: () => import('highlight.js/lib/languages/go'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  xml: () => import('highlight.js/lib/languages/xml'),
  css: () => import('highlight.js/lib/languages/css'),
  json: () => import('highlight.js/lib/languages/json'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
  bash: () => import('highlight.js/lib/languages/bash'),
  powershell: () => import('highlight.js/lib/languages/powershell'),
};

type LowlightInstance = Awaited<ReturnType<typeof loadLowlight>>;
let highlighter: LowlightInstance | null = null;
let lowlightLoading: Promise<LowlightInstance> | null = null;
const loadedGrammars = new Set<string>();
const grammarLoading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

async function loadLowlight() {
  const { createLowlight } = await import('lowlight');
  return createLowlight();
}

function notifyLoaded() {
  for (const listener of listeners) listener();
}

export function subscribeHighlightLoaded(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function ensureGrammar(canonical: string) {
  if (loadedGrammars.has(canonical) || !Object.hasOwn(loaders, canonical)) return;
  if (grammarLoading.has(canonical)) return;
  const task = (async () => {
    if (!highlighter) {
      lowlightLoading ??= loadLowlight();
      highlighter = await lowlightLoading;
    }
    const mod = await loaders[canonical]();
    highlighter.register(canonical, mod.default);
    if (highlightAliases[canonical]) highlighter.registerAlias({ [canonical]: highlightAliases[canonical] });
    loadedGrammars.add(canonical);
    notifyLoaded();
  })()
    .catch(() => {})
    .finally(() => {
      grammarLoading.delete(canonical);
    });
  grammarLoading.set(canonical, task);
}

export function highlightCode(info: string, code: string): Root | null {
  const resolved = languageOption(info) ?? info.toLowerCase();
  if (!resolved || plainText.includes(resolved)) return null;
  const canonical = canonicalMap.get(resolved) ?? resolved;
  if (!Object.hasOwn(loaders, canonical)) return null;
  if (!highlighter || !loadedGrammars.has(canonical)) {
    ensureGrammar(canonical);
    return null;
  }
  return highlighter.registered(resolved) ? highlighter.highlight(resolved, code) : null;
}

let previewOptionsPromise: Promise<{
  languages: Record<string, LanguageFn>;
  aliases: Record<string, string[]>;
  plainText: string[];
}> | null = null;

export function getCodeHighlightOptions() {
  previewOptionsPromise ??= Promise.all(
    Object.entries(loaders).map(async ([name, load]) => [name, (await load()).default] as const),
  ).then((entries) => ({
    languages: Object.fromEntries(entries),
    aliases: highlightAliases,
    plainText,
  }));
  return previewOptionsPromise;
}
