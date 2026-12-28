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
          {title}
          <small>{help}</small>
        </span>
        <input
          type="checkbox"
          aria-label={title}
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
        自动保存间隔
        <select
          aria-label="自动保存间隔"
          disabled={!value.automatic}
          value={value.seconds}
          onChange={(e) => onChange({ ...value, seconds: Number(e.target.value) as SaveSettings['seconds'] })}
        >
          {intervals.map((n) => (
            <option key={n} value={n}>
              {n} 秒
            </option>
          ))}
        </select>
      </label>
      {toggle('protect', '本地草稿保护', '在本机应用数据目录保留未保存的正文。关闭后不会删除已有草稿。')}
      {toggle('prompt', '启动时检查未恢复草稿', '打开笔记库时显示草稿恢复提示。')}
      {toggle('showStatus', '显示保存状态', '在底部显示保存进度。写入失败和冲突始终提示。')}
      <div className="save-manage">
        <span>
          未恢复草稿<small>{available ? '当前笔记库 · ' + count + ' 条' : '请先打开笔记库'}</small>
        </span>
        <button className="button" disabled={!available} onClick={manage}>
          <FileClock size={15} />
          管理草稿
        </button>
      </div>
    </div>
  );
}
