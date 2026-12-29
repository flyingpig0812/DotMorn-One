import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useRef, useState } from 'react';
import { bytes, restricted, viewer } from '../../../shared/attachment-formats.ts';
import type { PreviewData } from '../../../shared/attachment-formats.ts';
import { encoded, external, FileIcon, Player, referenceLabel } from './attachment-ui.tsx';
import type { LocationRef } from '../../../shared/library.ts';
import { copyAttachmentLink } from './attachment-link.ts';

import { Contents } from './AttachmentContent.tsx';
export default function AttachmentViewer({ root, path }: { root: string; path: string }) {
  const [p, choose] = useState(path),
    [d, load] = useState<PreviewData>(),
    [err, fail] = useState(''),
    [src, image] = useState(''),
    [zoom, scale] = useState(0),
    [angle, rotate] = useState(0),
    [files, list] = useState<string[]>([]),
    [refs, show] = useState<LocationRef[]>();
  const host = useRef<HTMLElement>(null),
    request = useRef(0),
    k = viewer(p),
    api = hostPlatform.desktop;
  const safe = (job: Promise<unknown>) => void job.catch((e) => fail(e.message));
  useEffect(() => {
    let alive = true;
    load(undefined);
    image('');
    scale(0);
    rotate(0);
    fail('');
    show(undefined);
    safe(
      (async () => {
        const data = await api.assetView(root, p);
        if (!alive) return;
        load(data);
        if (k === 'image') {
          const url = await api.image('root.md', encoded(p));
          if (!alive) return;
          if (!url) throw Error('图片过大、内容受限或无法解码');
          image(url);
          const all = await api.catalog(root, false);
          if (alive) list(all.files.filter((f) => viewer(f.path) === 'image').map((f) => f.path));
        }
      })(),
    );
    return () => {
      alive = false;
      request.current++;
    };
  }, [root, p]);
  const active = files.indexOf(p);
  return (
    <section ref={host} className="dt-page att-view">
      <div className="dt-row">
        <FileIcon path={p} />
        <strong>{p}</strong>
        {d && bytes(d.size)}
        {!restricted(p) && <button onClick={() => safe(external(root, p))}>{tr('files.openExternally')}</button>}
        <button onClick={() => safe(api.fileTool(root, p, 'reveal'))}>{tr('files.locate')}</button>
        <button onClick={() => safe(api.assetSave(root, p))}>{tr('files.saveAs')}</button>
        <button onClick={() => safe(navigator.clipboard.writeText(p))}>{tr('files.copyPath')}</button>
        <button onClick={() => safe(navigator.clipboard.writeText(p.split('/').pop()!))}>{tr('files.copyFileName')}</button>
        <button onClick={() => safe(copyAttachmentLink(root, p))}>
          {tr('files.copyLink')}
        </button>
        <button
          onClick={() => {
            const id = ++request.current;
            void api.catalog(root, true).then((catalog) => {
              if (id === request.current) show(catalog.files.find((file) => file.path === p)?.refs ?? []);
            }).catch((e) => {
              if (id === request.current) fail(e.message);
            });
          }}
        >
          {tr('files.viewReferences')}
        </button>
      </div>
      {refs?.length === 0 && <p role="status">{tr('files.noKnownReferences')}</p>}
      {refs?.map((r, i) => (
        <p key={i}>{referenceLabel(r)}</p>
      ))}
      {err && <p role="alert">{uiMessage(err)}</p>}
      {d && (
        <span key={p} style={{ display: 'contents' }}>
          {k === 'external' ? (
            <p>{tr('files.noBuiltInPreviewLocateTheFile')}</p>
          ) : d.url ? (
            <Player url={d.url} size={d.size} video={k === 'video'} />
          ) : k === 'image' ? (
            <>
              <div className="dt-row">
                {[-1, 1].map((n) => (
                  <button
                    key={n}
                    disabled={files.length < 2}
                    onClick={() => choose(files[(active + n + files.length) % files.length])}
                  >
                    {n < 0 ? tr('files.previousImage') : tr('files.nextImage')}
                  </button>
                ))}
                <button onClick={() => scale(0)}>{tr('files.fitToWindow')}</button>
                <button onClick={() => scale(1)}>{tr('files.actualSize')}</button>
                <button onClick={() => scale(Math.max(0.1, (zoom || 1) - 0.2))}>{tr('files.zoomOut')}</button>
                <button onClick={() => scale(Math.min(8, (zoom || 1) + 0.2))}>{tr('files.zoomIn')}</button>
                <button onClick={() => rotate(angle + 90)}>{tr('files.rotate')}</button>
                <button
                  onClick={() =>
                    safe(
                      document.fullscreenElement ? document.exitFullscreen() : host.current!.requestFullscreen(),
                    )
                  }
                >
                  {tr('files.fullScreen')}
                </button>
                <button
                  onClick={() =>
                    safe(
                      (async () => {
                        const el = host.current!.querySelector('img')!,
                          c = document.createElement('canvas');
                        c.width = el.naturalWidth;
                        c.height = el.naturalHeight;
                        c.getContext('2d')!.drawImage(el, 0, 0);
                        const blob = await new Promise<Blob>((ok, no) =>
                          c.toBlob((b) => (b ? ok(b) : no(Error('复制失败')))),
                        );
                        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                      })(),
                    )
                  }
                >
                  {tr('files.copyImage')}
                </button>
              </div>
              <div
                className="att-photo"
                onWheel={(e) => scale(Math.min(8, Math.max(0.1, (zoom || 1) - Math.sign(e.deltaY) * 0.1)))}
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    e.currentTarget.scrollBy(-e.movementX, -e.movementY);
                }}
              >
                {src && (
                  <img
                    draggable={false}
                    src={src}
                    alt={p}
                    onLoad={(e) =>
                      (e.currentTarget.title =
                        e.currentTarget.naturalWidth + ' × ' + e.currentTarget.naturalHeight)
                    }
                    style={{
                      maxWidth: zoom ? 'none' : '100%',
                      maxHeight: zoom ? 'none' : '100%',
                      transform: 'rotate(' + angle + 'deg) scale(' + (zoom || 1) + ')',
                    }}
                  />
                )}
              </div>
            </>
          ) : (
            <Contents d={d} p={p} />
          )}
        </span>
      )}
    </section>
  );
}
