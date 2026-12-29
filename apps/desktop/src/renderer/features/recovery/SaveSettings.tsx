import { tr, uiLabel } from '../../../i18n/index.ts';
import { FileClock } from 'lucide-react';
import { intervals, type SaveSettings } from '../../../shared/drafts.ts';

export function SavePreferences({
  value,
  onChange,
  count,
  manage,
  available,
}: {
  value: SaveSettings;
  onChange: (v: SaveSettings) => void;
  count: number;
  manage: () => void;
  available: boolean;
}) {
  function toggle(key: Exclude<keyof SaveSettings, 'seconds'>, title: string, help: string) {
    return (
      <label>
        <span>
          {uiLabel(title)}
          <small>{uiLabel(help)}</small>
        </span>
        <input
          type="checkbox"
          aria-label={uiLabel(title)}
          checked={value[key]}
          onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
        />
      </label>
    );
  }
  return (
    <div className="save-prefs">
      {toggle('automatic', '自动保存', '停止输入后写入笔记或白板。Ctrl+S 可立即保存。')}
      <label>
        {tr('backup.autosaveInterval')}
        <select
          aria-label={tr('backup.autosaveInterval')}
          disabled={!value.automatic}
          value={value.seconds}
          onChange={(e) => onChange({ ...value, seconds: Number(e.target.value) as SaveSettings['seconds'] })}
        >
          {intervals.map((n) => (
            <option key={n} value={n}>
              {tr('interfaceText.seconds', {count: n})}
            </option>
          ))}
        </select>
      </label>
      {toggle('protect', '本地草稿保护', '在本机应用数据目录保留未保存的正文。关闭后不会删除已有草稿。')}
      {toggle('prompt', '启动时检查未恢复草稿', '打开笔记库时显示草稿恢复提示。')}
      {toggle('showStatus', '显示保存状态', '在底部显示保存进度。写入失败和冲突始终提示。')}
      <div className="save-manage">
        <span>
          {tr('backup.unrecoveredDrafts')}<small>{available ? tr('backup.currentVault') + ' ' + count + ' ' + tr('database.rows') : tr('background.openAVaultFirst')}</small>
        </span>
        <button className="button" disabled={!available} onClick={manage}>
          <FileClock size={15} />
          {tr('backup.manageDrafts')}
        </button>
      </div>
    </div>
  );
}
