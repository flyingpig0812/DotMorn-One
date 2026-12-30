import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
import { useState } from 'react';
import {
  printDefaults,
  type Format,
  type TransferRequest,
  type TransferResult,
} from '../../../shared/transfer.ts';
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
      warn(uiMessage((e as Error).message) + tr('editor.runThePreflightCheckAgain'));
    } finally {
      lock(false);
    }
  }
  return (
    <section className="dt-page">
      <h2>{tr('editor.importExport')}</h2>
      <p>{tr('editor.openAnyExistingVaultDirectlyImportCreates')}</p>
      <fieldset className="dt-row" disabled={busy} onChange={reset}>
        <select
          value={format}
          className="dt-input"
          aria-label={tr('editor.output')}
          onChange={(e) => mode(e.target.value as Format)}
        >
          {Object.entries(formats).map(([k, n]) => (
            <option value={k} key={k}>
              {n}
            </option>
          ))}
        </select>
        {format !== 'import' && (
          <select className="dt-input" aria-label={tr('editor.shareScope')} value={scope} onChange={(e) => pick(e.target.value)}>
            <option value="">{full ? tr('editor.entireVault') : tr('editor.chooseANote')}</option>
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
            {tr('editor.selectionOnly')}
          </label>
        )}
        {single && format !== 'plain' && (
          <>
            <select
              aria-label={tr('editor.paperSize')}
              className="dt-input"
              value={paper.size}
              onChange={(e) => settings({ ...paper, size: e.target.value as 'A4' | 'Letter' })}
            >
              <option>A4</option>
              <option>Letter</option>
            </select>
            <label>
              {tr('editor.marginsMm')}{' '}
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
              {tr('editor.wrapCode')}
            </label>
            {format === 'pdf' && (
              <label>
                <input
                  type="checkbox"
                  checked={paper.pages}
                  onChange={(e) => settings({ ...paper, pages: e.target.checked })}
                />
                {tr('editor.pageNumbers')}
              </label>
            )}
          </>
        )}
      </fieldset>
      <div className="dt-row">
        <button disabled={busy || (single && !choices.includes(scope))} onClick={() => void start()}>
          {busy ? tr('editor.working') : tr('editor.preflightPreview')}
        </button>
        {report?.token && (
          <button disabled={!included.length || busy} onClick={() => void start(true)}>
            {tr('common.confirm')} {uiLabel(formats[format])}
          </button>
        )}
      </div>
      {err && <p role="alert">{uiMessage(err)}</p>}
      {report && (
        <>
          <p role="status">
            {uiMessage(report.message)} {report.name}{' '}
            {report.ok
              ? tr('editor.write') + ' ' + report.ok.length + ' ' + tr('editor.itemsFailed') + ' ' + report.failed?.length + ' ' + tr('editor.items')
              : tr('editor.selected') + ' ' + included.length + ' ' + tr('editor.items')}{' '}
            {tr('editor.skipped')} {report.rows.filter((x) => x.skip).length} {tr('editor.items')}
          </p>
          {report.failed?.map((t) => (
            <p key={t}>{t}</p>
          ))}
          {report.token && (
            <p>{tr('editor.hintsMayMissPrivateInformationReviewAttachments')}</p>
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
                  {r.path} · {r.size} B　{uiMessage(r.skip) || r.warnings.map((warning) => uiMessage(warning)).join(tr('common.listSeparator'))}
                </label>
              </div>
            ))}
          </div>
          {report.html && <iframe className="share-paper" title={tr('editor.printPreview')} sandbox="" srcDoc={report.html} />}
        </>
      )}
    </section>
  );
}
