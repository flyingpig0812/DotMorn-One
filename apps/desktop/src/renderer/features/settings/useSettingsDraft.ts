import {cancelLanguage, previewLanguage, selectedLanguage, tr} from '../../../i18n/index.ts';
import {preference} from '../../../i18n/detection.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import type { SyncConfig, SyncKeys } from '../../../shared/sync.ts';
import { type TrayOptions } from '../../../shared/tray.ts';
import { defaultRestore, restorePreferences } from '../../../shared/workspace-view.ts';
import { useEffect, useState } from 'react';
import { settings as assetSettings } from '../attachments/attachment-ui.tsx';
import { readLocal } from '../../lib/local.ts';
import { applyTheme } from './theme.ts';
import { currentTheme, preferenceFile } from '../../../shared/preferences.ts';
import { type NetworkSettings } from '../../../shared/network.ts';
import { currentLayout, arrange, options, apply, type SettingsProps } from './settingsModel.ts';
import { bindings } from './keyboard-shortcuts.ts';

export function useSettingsDraft(props: SettingsProps) {
  const { root, initialNetwork, saveOptions, theme, initialIndex, initialToolbar, previewRail, startPage, sync } = props;
  const [locale, setLocale] = useState(selectedLanguage);
  function selectLocale(value: string) {
    const next = preference(value, false);
    setLocale(next);
    void previewLanguage(next).catch(() => {
      if (selectedLanguage() !== next) return;
      void cancelLanguage();
      setLocale(selectedLanguage());
      error(tr('settings.loadError'));
    });
  }
  useEffect(() => () => { void cancelLanguage(); }, []);
  const [reset, askReset] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [assetOpts, opts] = useState(() => assetSettings(root || ''));
  const [assetRule, rule] = useState(readLocal<string>('asset:' + root, 'Assets'));
  const [compress, compressSet] = useState(readLocal('compress:' + root, false));
  const [language, setLanguage] = useState(readLocal<string>('defaultCode', 'recent'));
  useEffect(() => {
    if (initialNetwork) show('network');
  }, [initialNetwork]);
  const [network, setNetwork] = useState<NetworkSettings>();
  const [networkChanged, touchNetwork] = useState(false);
  useEffect(() => {
    void hostPlatform.sync
      .getNetwork()
      .then(setNetwork)
      .catch(() => error('无法读取网络配置。'));
  }, []);
  const [saving, setSaving] = useState(saveOptions);
  const [tray, updateTray] = useState<TrayOptions>();
  const [changedTray, markTray] = useState(false);
  useEffect(() => {
    void hostPlatform.shell
      .getTray()
      .then(updateTray)
      .catch(() => error('无法读取启动与退出设置。'));
  }, []);
  const [restore, setRestore] = useState(() => restorePreferences(readLocal('workspaceRestore', defaultRestore)));
  const [showLayouts, toggleLayouts] = useState(false);
  const [initial] = useState(options),
    [v, change] = useState(initial),
    [palette, color] = useState(theme);
  const [keys, bind] = useState(bindings),
    [locate, loc] = useState(readLocal('locate:' + root, true));
  const [order, sort] = useState(readLocal('sort:' + root, 0)),
    [err, error] = useState(''),
    [tab, show] = useState(initialToolbar ? 'toolbar' : initialIndex ? 'index' : startPage ? 'sync' : 'appearance');
  const [indexDraft, changeIndex] = useState<import('../background/Background.tsx').IndexDraft>();
  const [form, edit] = useState<{ config: SyncConfig; keys: SyncKeys }>();
  const [mcpDraft, editMcp] = useState<import('../../../shared/mcp.ts').Policy>();
  async function applySync() {
    if (!form) return true;
    const result = await sync.request({ kind: 'configure', ...form });
    if (result.error) {
      error(result.message);
      show('sync');
      return false;
    }
    error('');
    edit(undefined);
    return true;
  }
  const [base] = useState(currentLayout),
    [look, choose] = useState(base),
    [needle, search] = useState('');
  useEffect(() => { previewRail?.(look.pinnedRail); }, [previewRail, look.pinnedRail]);
  const [pending, preview] = useState<ReturnType<typeof preferenceFile>>();
  const [light, systemLight] = useState(() => matchMedia('(prefers-color-scheme: light)').matches);
  const actual = currentTheme(look.system, palette, light);
  const portable = () => preferenceFile({ version: 1, theme: palette, keys, layout: look });
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: light)'),
      sync = () => systemLight(media.matches);
    const back = document.activeElement as HTMLElement;
    media.addEventListener('change', sync);
    document.querySelector<HTMLElement>('.prefs header button')?.focus();
    return () => {
      media.removeEventListener('change', sync);
      if (back?.isConnected) back.focus();
    };
  }, []);
  useEffect(() => {
    apply(v);
    applyTheme(actual);
    arrange(look);
  }, [v, actual, look]);
  return {
    locale,
    selectLocale,
    initial,
    base,
    keys,
    error,
    bind,
    submitting,
    setSubmitting,
    networkChanged,
    network,
    show,
    assetOpts,
    v,
    mcpDraft,
    editMcp,
    applySync,
    assetRule,
    compress,
    language,
    order,
    locate,
    restore,
    saving,
    changedTray,
    tray,
    indexDraft,
    look,
    actual,
    tab,
    setNetwork,
    touchNetwork,
    setLanguage,
    form,
    edit,
    changeIndex,
    setSaving,
    palette,
    choose,
    color,
    loc,
    sort,
    err,
    askReset,
    reset,
    setRestore,
    change,
    rule,
    compressSet,
    opts,
    markTray,
    updateTray,
    portable,
    preview,
    pending,
    showLayouts,
    toggleLayouts,
    needle,
    search,
  };
}
export type SettingsDraftModel = ReturnType<typeof useSettingsDraft>;
