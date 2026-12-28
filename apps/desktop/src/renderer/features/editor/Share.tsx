import { useState } from 'react';
import { printDefaults, type Format, type TransferRequest, type TransferResult } from '../../../shared/transfer.ts';
const formats: Record<Format, string> = {
  markdown: 'Markdown 携带包',
  html: '离线 HTML',
  pdf: '导出 PDF',
  print: '打印',
  plain: '复制纯文本',
  rich: '复制富文本',
  import: '从文件夹复制导入',
};
export default function Share({
  files,
  source,
  submit,
}: {
  files: string[];
  source?: { path: string; selection?: string };
  submit: (r: TransferRequest) => Promise<TransferResult>;
}) {
  const [format, mode] = useState<Format>(source?.selection ? 'pdf' : 'markdown'),
    [scope, pick] = useState(source?.path ?? ''),
    [paper, settings] = useState(printDefaults);
  const [selection, select] = useState(!!source?.selection),
    [report, show] = useState<TransferResult>(),
    [included, set] = useState<string[]>([]),
    [busy, lock] = useState(false),
    [err, warn] = useState('');
  const full = ['import', 'markdown'].includes(format),
    single = !full;
  const choices = files.filter((p) => (full ? /\.(md|base|canvas)$/i.test(p) : /\.md$/i.test(p)));
  const folders = Array.from(
    new Set(
      choices.flatMap((p) =>
        p
          .split('/')
          .slice(0, -1)
          .map((_, i) =>
            p
              .split('/')
              .slice(0, i + 1)
              .join('/'),
          ),
      ),
    ),
  );
  function reset() {
    show(undefined);
    warn('');
  }
  async function start(apply = false) {
    lock(true);
    reset();
    try {
      const res = await submit({
        format,
        scope,
        paper,
        selection: single && selection && source?.path === scope ? source.selection : undefined,
        ...(apply ? { include: included, token: report!.token } : {}),
      });
      show(res);
      set(res.rows.filter((x) => !x.skip).map((x) => x.path));
    } catch (e) {
      warn((e as Error).message + '。请重新预检。');
    } finally {
      lock(false);
    }
  }
  return (
    <section className="dt-page">
      <h2>导入与导出</h2>
      <p>可直接打开已有笔记库。复制导入只写入新目录。导出排除托管收件箱、回收站、草稿、历史和隐藏文件。</p>
      <fieldset className="dt-row" disabled={busy} onChange={reset}>
        <select
          value={format}
          className="dt-input"
          aria-label="输出方式"
          onChange={(e) => mode(e.target.value as Format)}
        >
          {Object.entries(formats).map(([k, n]) => (
            <option value={k} key={k}>
              {n}
            </option>
          ))}
        </select>
        {format !== 'import' && (
          <select
            className="dt-input"
            aria-label="分享范围"
            value={scope}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">{full ? '整个笔记库' : '请选择笔记'}</option>
            {full &&
              folders.map((p) => (
                <option key={p} value={p}>
                  {p}/
                </option>
              ))}
            {choices.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        )}
        {single && source?.selection && scope === source.path && (
          <label>
            <input type="checkbox" checked={selection} onChange={(e) => select(e.target.checked)} />
            仅选区
          </label>
        )}
        {single && format !== 'plain' && (
          <>
            <select
              aria-label="纸张"
              className="dt-input"
              value={paper.size}
              onChange={(e) => settings({ ...paper, size: e.target.value as 'A4' | 'Letter' })}
            >
              <option>A4</option>
              <option>Letter</option>
            </select>
            <label>
              边距 mm{' '}
              <input
                style={{ width: 60 }}
                type="number"
                min="8"
                max="35"
                value={paper.margin}
                onChange={(e) => settings({ ...paper, margin: Number(e.target.value) })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={paper.wrap}
                onChange={(e) => settings({ ...paper, wrap: e.target.checked })}
              />
              代码换行
            </label>
            {format === 'pdf' && (
              <label>
                <input
                  type="checkbox"
                  checked={paper.pages}
                  onChange={(e) => settings({ ...paper, pages: e.target.checked })}
                />
                页码
              </label>
            )}
          </>
        )}
      </fieldset>
      <div className="dt-row">
        <button disabled={busy || (single && !choices.includes(scope))} onClick={() => void start()}>
          {busy ? '正在处理…' : '预检与预览'}
        </button>
        {report?.token && (
          <button disabled={!included.length || busy} onClick={() => void start(true)}>
            确认{formats[format]}
          </button>
        )}
      </div>
      {err && <p role="alert">{err}</p>}
      {report && (
        <>
          <p role="status">
            {report.message} {report.name}{' '}
            {report.ok
              ? '写入 ' + report.ok.length + ' 项，失败 ' + report.failed?.length + ' 项'
              : '选中 ' + included.length + ' 项'}{' '}
            · 跳过 {report.rows.filter((x) => x.skip).length} 项
          </p>
          {report.failed?.map((t) => (
            <p key={t}>{t}</p>
          ))}
          {report.token && (
            <p>提示只标位置，无法识别所有隐私信息。请核对附件与正文，确认后继续。打印分页以输出为准。</p>
          )}
          <div className="share-list">
            {report.rows.map((r) => (
              <div key={r.path}>
                <label>
                  {report.token && full && !r.skip && (
                    <input
                      type="checkbox"
                      checked={included.includes(r.path)}
                      onChange={(e) =>
                        set(e.target.checked ? [...included, r.path] : included.filter((p) => p !== r.path))
                      }
                    />
                  )}
                  {r.path} · {r.size} B　{r.skip || r.warnings.join('、')}
                </label>
              </div>
            ))}
          </div>
          {report.html && <iframe className="share-paper" title="打印预览" sandbox="" srcDoc={report.html} />}
        </>
      )}
    </section>
  );
}
