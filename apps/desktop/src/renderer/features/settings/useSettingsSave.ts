import {saveLanguage} from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { writeLocal } from '../../lib/local.ts';
import { applyTheme } from './theme.ts';
import { conflict } from '../../../shared/preferences.ts';
import { validateNetwork } from '../../../shared/network.ts';
import { arrange, apply, type SettingsProps } from './settingsModel.ts';
import type { SettingsDraftModel } from './useSettingsDraft.ts';

export function useSettingsSave(settingsDraftModel: SettingsDraftModel, props: SettingsProps) {
  const {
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
  } = settingsDraftModel;
  const { theme, done, root, saveTheme, commitSaveOptions } = props;
  const cancel = () => {
    apply(initial);
    applyTheme(theme);
    arrange(base);
    done();
  };
  function assign(id: string, value: string, scope: string) {
    const reason = conflict(id, value, keys);
    if (reason) {
      error(reason);
      return;
    }
    error('');
    bind({ ...keys, [id]: value });
  }
  async function save() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await commitSettings();
    } finally {
      setSubmitting(false);
    }
  }
  async function commitSettings() {
    if (networkChanged && network) {
      try {
        validateNetwork(network);
      } catch (e) {
        error((e as Error).message);
        show('network');
        return;
      }
    }
    if (
      root &&
      (assetOpts.single > assetOpts.total ||
        assetOpts.folder.split('/').some((p) => !p || p.startsWith('.') || /[\\:*?"<>|]|[. ]$/.test(p)))
    ) {
      error('请检查附件目录及大小限制');
      show('attachments');
      return;
    }
    if (!v.font.trim() || !v.mono.trim() || v.size < 11 || v.size > 32 || v.height < 1 || v.height > 3) {
      error('请检查字体、字号和行高');
      show('editor');
      return;
    }
    if (mcpDraft) {
      try {
        await hostPlatform.integrations.mcp({ op: 'save', policy: mcpDraft });
        editMcp(undefined);
      } catch (e) {
        error((e as Error).message);
        show('mcp');
        return;
      }
    }
    if (!(await applySync())) return;
    try {
      if (
        (root &&
          (!writeLocal('attachments:' + root, assetOpts) ||
            !writeLocal('asset:' + root, assetRule) ||
            !writeLocal('compress:' + root, compress))) ||
        !writeLocal('defaultCode', language) ||
        !apply(v, true) ||
        !writeLocal('bindings', keys) ||
        !writeLocal('editor', v) ||
        (root && (!writeLocal('sort:' + root, order) || !writeLocal('locate:' + root, locate)))
      )
        throw Error();
      if (!writeLocal('workspaceRestore', restore)) throw Error();
      await hostPlatform.history.setSaveSettings(saving);
      if (changedTray && tray) {
        try {
          await hostPlatform.shell.setTray(tray);
        } catch (e) {
          error(String(e));
          show('startup');
          return;
        }
      }
      if (indexDraft) {
        await hostPlatform.library.indexPrefs(indexDraft.id, indexDraft.value);
        writeLocal('job-progress', indexDraft.visible);
      }
      if (networkChanged && network) await hostPlatform.sync.saveNetwork(network);
      // Finish the fallible services first. On a failed theme write keep
      // the stored system preference consistent with the previous palette.
      if (!writeLocal('appearance', look)) throw Error();
      try {
        await saveTheme(actual);
        await saveLanguage();
      } catch (e) {
        writeLocal('appearance', base);
        throw e;
      }
      commitSaveOptions(saving);
      done(actual);
    } catch {
      error('本机偏好保存失败，请检查配置目录。');
    }
  }
  return { cancel, save, assign };
}
export type SettingsSaveModel = ReturnType<typeof useSettingsSave>;
