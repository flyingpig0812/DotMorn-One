import { tr, uiMessage } from '../../../i18n/index.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { useEffect, useState, useRef } from 'react';
import mermaid from 'mermaid';
let serial = 0;
export default function Diagram({ source }: { source: string }) {
  const [svg, set] = useState(''),
    [error, report] = useState(''),
    [raw, toggle] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    const render = async () => {
      if (
        source.length > 24000 ||
        source.split('\n').length > 500 ||
        /%%\s*\{|^\s*---|<\s*(?:script|iframe|img)/i.test(source)
      )
        throw Error('请精简图表或移除外部资源与配置。');
      const dark = host.current?.closest('[data-theme="dark"]');
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: dark ? 'dark' : 'default',
        maxEdges: 500,
        suppressErrorRendering: true,
      });
      const { svg } = await mermaid.render('dtDiagram' + ++serial, source);
      if (active) set('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    };
    set('');
    report('');
    void render().catch((e) => {
      if (active) report(String(e).slice(0, 320));
    });
    return () => {
      active = false;
    };
  }, [source]);
  function png() {
    const img = host.current?.querySelector('img');
    if (!img) return;
    const canvas = document.createElement('canvas'),
      scale = Math.min(2, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = img.naturalWidth * scale;
    canvas.height = img.naturalHeight * scale;
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const a = document.createElement('a');
    a.href = canvas.toDataURL();
    a.download = 'diagram.png';
    a.click();
  }
  return (
    <div className="dt-diagram" ref={host}>
      <button onClick={() => toggle(!raw)}>{raw ? tr('editor.diagram') : tr('files.source')}</button>
      <button onClick={() => void hostPlatform.shell.copyCode(source)}>{tr('editor.copySource')}</button>
      {svg && (
        <>
          <a href={svg} download="diagram.svg">
            SVG
          </a>{' '}
          <button disabled={raw} onClick={png}>
            PNG
          </button>
        </>
      )}
      {error && <p role="alert">{uiMessage(error)}</p>}
      {raw || error ? (
        <pre>{source}</pre>
      ) : svg ? (
        <img alt={tr('editor.mermaidDiagram')} src={svg} onDoubleClick={(e) => e.currentTarget.classList.toggle('large')} />
      ) : (
        <small>{tr('editor.renderingDiagram')}</small>
      )}
    </div>
  );
}
