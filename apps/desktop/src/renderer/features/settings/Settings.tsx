import { loadFeature } from '../../lib/lazy-load.ts';
const About = loadFeature(() => import('../update/About.tsx'));
import { ConfirmDialog } from '../../ui/ConfirmDialog.tsx';
import { SettingsNavigation } from './SettingsNavigation.tsx';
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
        aria-label="设置"
        aria-modal="true"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') cancel();
        }}
      >
        <header>
          <Settings2 size={19} />
          <strong>设置</strong>
          <button className="icon-button" aria-label="关闭设置" onClick={cancel}>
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
          <div key={tab} className="pref-content" role="region" aria-label={tab}>
            <h2>{tab}</h2>
            {tab === '文件关联' ? (
              <Suspense fallback={<p>正在读取文件关联…</p>}><FileAssociations /></Suspense>
            ) : tab === '网络与代理' ? (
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
                <p>正在读取网络配置…</p>
              )
            ) : tab === '附件管理' ? (
              <>
                <AttachmentSection props={props} settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === 'Markdown' ? (
              <>
                <label>
                  新建代码块
                  <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                    <option value="recent">记住上次选择</option>
                    {languageGroups
                      .flatMap((g) => g.options)
                      .map((l) => (
                        <option key={l.value} value={l.value}>
                          {l.label}
                        </option>
                      ))}
                  </select>
                </label>
                <MarkdownSettings />
              </>
            ) : tab === '启动与退出' ? (
              <>
                <StartupSection settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === 'MCP 与 AI 工具' ? (
              <Suspense fallback={<p>正在读取 MCP 配置…</p>}>
                <McpSettings root={root} draft={mcpDraft} edit={editMcp} />
              </Suspense>
            ) : tab === '数据同步' ? (
              root ? (
                <Suspense fallback={<p>正在读取同步设置…</p>}>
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
                <p>请先打开要设置同步的笔记库。</p>
              )
            ) : tab === '关于与更新' ? (
              <Suspense fallback={<p>正在读取版本信息…</p>}>
                <About dirty={dirty} network={() => show('网络与代理')} />
              </Suspense>
            ) : tab === '工具条与侧栏' ? (
              <>
                <ToolbarSection settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === '索引与性能' ? (
              <IndexSettings draft={indexDraft} change={changeIndex} />
            ) : tab === '偏好迁移' ? (
              <>
                <MigrationSection settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === '保存与恢复' ? (
              <SavePreferences
                value={saving}
                onChange={setSaving}
                count={draftCount}
                manage={manage}
                available={!!root}
              />
            ) : tab === '外观与主题' ? (
              <>
                <h3>颜色主题</h3>
                <ThemeCards
                  value={look.system ? 'system' : palette}
                  select={(id) => {
                    choose({ ...look, system: id === 'system' });
                    if (id !== 'system') color(id);
                  }}
                />
                <label>
                  紧凑界面
                  <input
                    type="checkbox"
                    checked={look.dense}
                    onChange={(e) => choose({ ...look, dense: e.target.checked })}
                  />
                </label>
              </>
            ) : tab === '编辑器设置' ? (
              <>
                <EditorSection settingsDraftModel={settingsDraftModel} />
              </>
            ) : tab === '工作区布局' ? (
              <>
                <WorkspaceSection
                  settingsDraftModel={settingsDraftModel}
                  props={props}
                  settingsSaveModel={settingsSaveModel}
                />
              </>
            ) : tab === '快捷键' ? (
              <>
                <ShortcutsSection settingsDraftModel={settingsDraftModel} settingsSaveModel={settingsSaveModel} />
              </>
            ) : (
              <>
                <h3>当前笔记库</h3>
                <p>{root || '请先打开笔记库'}</p>

                <label>
                  自动定位当前笔记
                  <input type="checkbox" checked={locate} onChange={(e) => loc(e.target.checked)} />
                </label>
                <label>
                  默认排序
                  <select value={order} onChange={(e) => sort(+e.target.value)}>
                    {treeSorts.map((name, i) => (
                      <option key={i} value={i}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
        </div>
        {err && <p className="modal-error">{err}</p>}
        <div className="modal-actions">
          <button className="button" onClick={() => askReset(true)}>
            恢复默认设置
          </button>
          {reset && (
            <ConfirmDialog
              cancel={() => askReset(false)}
              accept={() => {
                askReset(false);
                setSaving(defaultSaves);
                setRestore(defaultRestore);
                choose(initialLayout);
                change(defaults);
                color('dark');
                loc(true);
                sort(0);
                bind(Object.fromEntries(commands.map(([id, , , d]) => [id, d])));
                error('');
              }}
            >
              恢复本机外观、编辑、保存、快捷键以及当前库排序和定位设置？笔记、历史与收藏均保留。
            </ConfirmDialog>
          )}
          <button className="button" onClick={cancel}>
            取消
          </button>
          <button className="button primary" onClick={save}>
            {submitting ? '正在保存…' : '保存设置'}
          </button>
        </div>
      </section>
    </div>
  );
}
