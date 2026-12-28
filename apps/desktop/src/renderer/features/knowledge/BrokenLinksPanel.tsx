import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Link2Off, RefreshCw, Wrench } from 'lucide-react';
import type { BrokenLinkFix, BrokenLinkItem, BrokenLinkScan } from '../../../shared/contracts.ts';

const kindLabels: Record<BrokenLinkItem['kind'], string> = {
  wiki: 'Wiki 链接',
  relative: '相对链接/图片',
  canvas: '白板文件卡片',
};

export function BrokenLinksPanel({
  root,
  busy,
  openNote,
  onFixed,
}: {
  root: string;
  busy: boolean;
  openNote: (path: string, line?: number) => Promise<void>;
  onFixed: () => Promise<void>;
}) {
  const [scan, setScan] = useState<BrokenLinkScan | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [notice, setNotice] = useState('');

  async function runScan() {
    setLoading(true);
    setNotice('');
    try {
      const result = await hostPlatform.knowledge.scanBrokenLinks(root);
      setScan(result);
      const nextChoices: Record<string, string> = {};
      const nextSelected = new Set<string>();
      for (const item of result.items) {
        if (item.candidates.length) {
          nextChoices[item.id] = item.candidates[0];
          if (item.candidates.length === 1) nextSelected.add(item.id);
        }
      }
      setChoices(nextChoices);
      setSelected(nextSelected);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '断链扫描失败。');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void runScan();
  }, [root]);

  async function applyFixes() {
    if (!scan || fixing || busy) return;
    const fixes: BrokenLinkFix[] = [];
    for (const id of selected) {
      const target = choices[id];
      if (target) fixes.push({ id, target });
    }
    if (!fixes.length) {
      setNotice('请先勾选至少一条有修复目标的断链。');
      return;
    }
    setFixing(true);
    setNotice('');
    try {
      const result = await hostPlatform.knowledge.fixBrokenLinks(root, scan.fingerprint, fixes);
      if (!result.ok && result.fixed === 0) {
        setNotice('文件在预览后被外部修改，已重新扫描，请再次确认。');
      } else {
        const parts = [`已修复 ${result.fixed} 处断链（涉及 ${result.affected.length} 个文件）`];
        if (result.conflicts.length) parts.push(`版本冲突跳过 ${result.conflicts.length} 个文件`);
        if (result.skipped) parts.push(`跳过 ${result.skipped} 项`);
        setNotice(parts.join('，') + '。');
        await onFixed();
      }
      await runScan();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '断链修复失败。');
    } finally {
      setFixing(false);
    }
  }

  const fixableCount = [...selected].filter((id) => !!choices[id]).length;

  return (
    <section className="properties-view broken-links-view" aria-label="断链检查">
      <header className="properties-header">
        <div>
          <Link2Off size={21} />
          <h1>断链检查与修复</h1>
        </div>
        <span>扫描外部重命名或移动导致的失效链接</span>
      </header>
      <div className="property-view-toolbar">
        <button
          type="button"
          className="button"
          disabled={loading || fixing || busy}
          onClick={() => void runScan()}
        >
          <RefreshCw size={14} />
          重新扫描
        </button>
        <button
          type="button"
          className="button primary"
          disabled={loading || fixing || busy || !fixableCount}
          onClick={() => void applyFixes()}
        >
          <Wrench size={14} />
          修复已选 ({fixableCount})
        </button>
        {scan && (
          <span className="property-view-unsaved" role="status">
            发现 {scan.items.length} 处断链
          </span>
        )}
      </div>
      {notice && (
        <p className="property-edit-notice" role="status">
          {notice}
        </p>
      )}
      {loading && <p className="base-notice">正在扫描全库引用…</p>}
      {!loading && scan && !scan.items.length && (
        <p className="base-notice">
          <Check size={16} /> 当前笔记库未发现断链。
        </p>
      )}
      {!loading && scan && scan.items.length > 0 && (
        <div className="properties-scroll base-scroll">
          <table aria-label="断链列表">
            <thead>
              <tr>
                <th scope="col" className="base-select-cell">
                  选
                </th>
                <th scope="col">来源文件</th>
                <th scope="col">类型</th>
                <th scope="col">失效目标</th>
                <th scope="col">原因</th>
                <th scope="col">候选修复目标</th>
              </tr>
            </thead>
            <tbody>
              {scan.items.map((item) => {
                const canFix = item.candidates.length > 0;
                return (
                  <tr key={item.id}>
                    <td className="base-select-cell">
                      <input
                        type="checkbox"
                        aria-label={'修复 ' + item.rawTarget}
                        disabled={!canFix || fixing || busy}
                        checked={selected.has(item.id)}
                        onChange={(event) =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (event.target.checked) next.add(item.id);
                            else next.delete(item.id);
                            return next;
                          })
                        }
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="property-note"
                        onClick={() => void openNote(item.path, item.line)}
                      >
                        <span>
                          {item.path}
                          {item.line ? ` · 第 ${item.line} 行` : ''}
                        </span>
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </button>
                    </td>
                    <td>{kindLabels[item.kind]}</td>
                    <td>
                      <code>{item.rawTarget}</code>
                    </td>
                    <td>{item.reason}</td>
                    <td>
                      {canFix ? (
                        <select
                          aria-label={'候选目标 ' + item.rawTarget}
                          value={choices[item.id] ?? item.candidates[0]}
                          disabled={fixing || busy}
                          onChange={(event) => setChoices((prev) => ({ ...prev, [item.id]: event.target.value }))}
                        >
                          {item.candidates.map((candidate) => (
                            <option key={candidate} value={candidate}>
                              {candidate}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="base-group-empty">无自动候选，请手动检查</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
