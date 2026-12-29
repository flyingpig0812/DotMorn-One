import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { loadFeature } from '../../lib/lazy-load.ts';
const About = loadFeature(() => import('../update/About.tsx'));
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx';

import { pageNames, SettingsNavigation } from './SettingsNavigation.tsx';
import { IndexSettings } from '../background/Background.tsx';
import { MarkdownSettings } from '../editor/MarkdownSettings.tsx';
import { Suspense, lazy } from 'react';
import { defaultRestore } from '../../../shared/workspace-view.ts';
import { SavePreferences } from '../recovery/SaveSettings.tsx';
import { defaultSaves } from '../../../shared/drafts.ts';
import { Settings2, X } from 'lucide-react';
import { ThemeCards } from './ThemePicker.tsx';
import { treeSorts } from '../files/TreeTools.tsx';
import { languageGroups } from '../editor/code-languages.ts';
import { commands, initialLayout } from '../../../shared/preferences.ts';
import { NetworkPanel } from '../sync/NetworkPanel.tsx';
import { defaults, type SettingsProps } from './settingsModel.ts';
import { useSettingsDraft } from './useSettingsDraft.ts';
import { useSettingsSave } from './useSettingsSave.ts';
import { AttachmentSection } from './sections/AttachmentSection.tsx';
import { StartupSection } from './sections/StartupSection.tsx';
import { ToolbarSection } from './sections/ToolbarSection.tsx';
import { MigrationSection } from './sections/MigrationSection.tsx';
import { EditorSection } from './sections/EditorSection.tsx';
import { WorkspaceSection } from './sections/WorkspaceSection.tsx';
import { ShortcutsSection } from './sections/ShortcutsSection.tsx';

const FileAssociations = lazy(() => import('./sections/file-associations/FileAssociationsSection.tsx'));
const McpSettings = lazy(() => import('../mcp/McpSettings.tsx'));
const SyncSettings = lazy(() => import('../sync/SyncSettings.tsx'));
export function Settings(props: SettingsProps) {
  const settingsDraftModel = useSettingsDraft(props);
  const settingsSaveModel = useSettingsSave(settingsDraftModel, props);
  const { hidden, root, backups, sync, git, refreshGit, startPage, dirty, draftCount, manage } = props;
  const {
    submitting,
    tab,
    show,
    error,
    network,
    setNetwork,
    touchNetwork,
    language,
    setLanguage,
    mcpDraft,
    editMcp,
    form,
    edit,
    applySync,
    indexDraft,
    changeIndex,
    saving,
    setSaving,
    look,
    palette,
    choose,
    color,
    locate,
    loc,
    order,
    sort,
    err,
    askReset,
    reset,
    setRestore,
    change,
    bind,
  } = settingsDraftModel;
  const { cancel, save } = settingsSaveModel;
  return (
    <div className="modal-layer" style={hidden ? { display: 'none' } : undefined}>
      <section
        className="modal prefs"
        inert={submitting}
        aria-busy={submitting}
        role="dialog"
        aria-label={tr('settings.title')}
        aria-modal="true"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') cancel();
        }}
      >
        <header>
          <Settings2 size={19} />
          <strong>{tr('settings.title')}</strong>
          <button className="icon-button" aria-label={tr('settings.closeSettings')} onClick={cancel}>
            <X size={16} />
          </button>
        </header>
        <div className="pref-body">
          <SettingsNavigation
            tab={tab}
            show={show}
            backups={
              root
                ? async () => {
                    error('');
                    if (!(await backups())) error('笔记未能保存，请先处理草稿或外部修改。');
                  }
                : undefined
            }
          />
          <div key={tab} className="pref-content" role="region" aria-label={uiLabel(pageNames[tab])}>
            <h2>{uiLabel(pageNames[tab])}</h2>
            {tab === 'associations' ? (
              <Suspense fallback={<p>{tr('settings.readingFileAssociations')}</p>}><FileAssociations /></Suspense>
            ) : tab === 'network' ? (
              network ? (
                <NetworkPanel
                  value={network}
                  change={(value) => {
                    setNetwork(value);
                    touchNetwork(true);
                    error('');
                  }}
                />
              ) : (
                <p>{tr('settings.readingNetworkSettings')}</p>
              )
            ) : tab === 'attachments' ? (
              <>
                <AttachmentSection props={props} settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === 'markdown' ? (
              <>
                <label>
                  {tr('settings.newCodeBlocks')}
                  <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                    <option value="recent">{tr('settings.rememberLastChoice')}</option>
                    {languageGroups
                      .flatMap((g) => g.options)
                      .map((l) => (
                        <option key={l.value} value={l.value}>
                          {uiLabel(l.label)}
                        </option>
                      ))}
                  </select>
                </label>
                <MarkdownSettings />
              </>
            ) : tab === 'startup' ? (
              <>
                <StartupSection settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === 'mcp' ? (
              <Suspense fallback={<p>{tr('settings.readingMcpConfiguration')}</p>}>
                <McpSettings root={root} draft={mcpDraft} edit={editMcp} />
              </Suspense>
            ) : tab === 'sync' ? (
              root ? (
                <Suspense fallback={<p>{tr('settings.readingSyncSettings')}</p>}>
                  <SyncSettings
                    sync={sync}
                    git={git}
                    refreshGit={refreshGit}
                    startPage={startPage}
                    form={form}
                    edit={edit}
                    apply={applySync}
                  />
                </Suspense>
              ) : (
                <p>{tr('settings.openTheVaultYouWantToSync')}</p>
              )
            ) : tab === 'about' ? (
              <Suspense fallback={<p>{tr('settings.readingVersionInformation')}</p>}>
                <About dirty={dirty} network={() => show('network')} />
              </Suspense>
            ) : tab === 'toolbar' ? (
              <>
                <ToolbarSection settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === 'index' ? (
              <IndexSettings draft={indexDraft} change={changeIndex} />
            ) : tab === 'migration' ? (
              <>
                <MigrationSection settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === 'save' ? (
              <SavePreferences
                value={saving}
                onChange={setSaving}
                count={draftCount}
                manage={manage}
                available={!!root}
              />
            ) : tab === 'appearance' ? (
              <>
                <h3>{tr("settings.displayLanguage")}</h3>
                <label>
                  {tr("settings.language")}
                  <select value={settingsDraftModel.locale} onChange={(e) => settingsDraftModel.selectLocale(e.target.value)}>
                    <option value="system">{tr("settings.systemDefault")}</option>
                    <option value="zh-CN" lang="zh-CN">简体中文</option>
                    <option value="zh-TW" lang="zh-TW">繁體中文</option>
                    <option value="en-US" lang="en-US">English</option>
                  </select>
                </label>
                <p className="pref-help">{tr("settings.languageHint")}</p>
                <h3>{tr("settings.theme")}</h3>
                <ThemeCards
                  value={look.system ? 'system' : palette}
                  select={(id) => {
                    choose({ ...look, system: id === 'system' });
                    if (id !== 'system') color(id);
                  }}
                />
                <label>
                  {tr('settings.compactLayout')}
                  <input
                    type="checkbox"
                    checked={look.dense}
                    onChange={(e) => choose({ ...look, dense: e.target.checked })}
                  />
                </label>
              </>
            ) : tab === 'editor' ? (
              <>
                <EditorSection settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === 'layout' ? (
              <>
                <WorkspaceSection
                  settingsDraftModel={settingsDraftModel}
                  props={props}
                  settingsSaveModel={settingsSaveModel}
                />
              </>
            ) : tab === 'shortcuts' ? (
              <>
                <ShortcutsSection settingsDraftModel={settingsDraftModel} settingsSaveModel={settingsSaveModel} />
              </>
            ) : (
              <>
                <h3>{tr('settings.currentVault')}</h3>
                <p>{root || tr('background.openAVaultFirst')}</p>

                <label>
                  {tr('settings.revealActiveNoteAutomatically')}
                  <input type="checkbox" checked={locate} onChange={(e) => loc(e.target.checked)} />
                </label>
                <label>
                  {tr('settings.defaultSort')}
                  <select value={order} onChange={(e) => sort(+e.target.value)}>
                    {treeSorts.map((name, i) => (
                      <option key={i} value={i}>
                        {uiLabel(name)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
        </div>
        {err && <p className="modal-error">{uiMessage(err)}</p>}
        <div className="modal-actions">
          <button className="button" onClick={() => askReset(true)}>
            {tr('settings.reset')}
          </button>
          {reset && (
            <ConfirmDialog
              cancel={() => askReset(false)}
              accept={() => {
                askReset(false);
                setSaving(defaultSaves);
                setRestore(defaultRestore);
                choose(initialLayout);
                settingsDraftModel.selectLocale('system');
                change(defaults);
                color('dark');
                loc(true);
                sort(0);
                bind(Object.fromEntries(commands.map(([id, , , d]) => [id, d])));
                error('');
              }}
            >
              {tr('settings.resetAppearanceLanguageEditingSavingShortcutsAnd')}
            </ConfirmDialog>
          )}
          <button className="button" onClick={cancel}>
            {tr('common.cancel')}
          </button>
          <button className="button primary" onClick={save}>
            {submitting ? tr('settings.saving') : tr('settings.save')}
          </button>
        </div>
      </section>
    </div>
  );
}
