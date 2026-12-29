import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useRef, useState } from 'react';
import { readLocal, writeLocal } from '../../lib/local.ts';
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import 'pdfjs-dist/build/pdf.worker.mjs';
export default function PdfView({ root, path }: { root: string; path: string }) {
  const key = 'pdf:' + JSON.stringify([root, path]);
  const [pdf, load] = useState<PDFDocumentProxy>(),
    [page, jump] = useState(readLocal(key, 1)),
    [zoom, scale] = useState(1),
    [err, fail] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true,
      dispose = () => {};
    void hostPlatform.desktop
      .pdfData(root, path)
      .then(async (data) => {
        if (!live) return;
        const job = getDocument({
          data,
          useWorkerFetch: false,
          useSystemFonts: true,
          disableFontFace: true,
          useWasm: false,
          disableAutoFetch: true,
        });
        dispose = () => void job.destroy();
        const doc = await job.promise;
        if (live) {
          jump((n) => Math.min(Math.max(1, n), doc.numPages));
          load(doc);
        }
      })
      .catch((e) => live && fail(String(e)));
    return () => {
      live = false;
      dispose();
    };
  }, [root, path]);
  useEffect(() => {
    if (!pdf) return;
    let alive = true,
      cancel = () => {};
    void pdf
      .getPage(page)
      .then(async (p) => {
        if (!alive) return;
        const viewport = p.getViewport({ scale: zoom * 1.5 }),
          el = canvas.current!;
        if (viewport.width * viewport.height > 25000000) throw Error('页面过大，请减小缩放');
        el.width = viewport.width;
        el.height = viewport.height;
        el.style.width = viewport.width / 1.5 + 'px';
        const task = p.render({ canvas: el, viewport });
        cancel = () => task.cancel();
        await task.promise;
        if (alive) {
          writeLocal(key, page);
          fail('');
        }
      })
      .catch((e) => alive && fail(String(e)));
    return () => {
      alive = false;
      cancel();
    };
  }, [page, pdf, zoom]);
  return (
    <div className="dt-page">
      <div className="dt-row" style={{ position: 'sticky', top: 0, background: 'var(--paper)', padding: 5 }}>
        <button disabled={page <= 1} onClick={() => jump(page - 1)}>
          {tr('files.previousPage')}
        </button>{' '}
        {page} / {pdf?.numPages ?? '…'}
        <button disabled={!pdf || page >= pdf.numPages} onClick={() => jump(page + 1)}>
          {tr('files.nextPage')}
        </button>
        <button onClick={() => scale(Math.max(0.4, zoom - 0.2))}>{tr('files.zoomOut')}</button>
        {Math.round(zoom * 100)}%<button onClick={() => scale(Math.min(3, zoom + 0.2))}>{tr('files.zoomIn')}</button>
        <button
          onClick={() =>
            hostPlatform.desktop
              .openAttachment('root.md', path.split('/').map(encodeURIComponent).join('/'))
              .catch((e) => fail(String(e)))
          }
        >
          {tr('files.openInSystemReader')}
        </button>
      </div>
      {err && <p className="dt-fail">{uiMessage(err)}</p>}
      <canvas aria-label={tr('files.pdfPage')} ref={canvas} />
    </div>
  );
}
