import { platform as hostPlatform } from '../../../platform/index.ts';
import { bufferedMedia, loadMedia } from '../../../platform/media.ts';
import { useEffect, useState } from 'react';
import {
  defaults,
  limits,
  errors,
  bytes,
  MiB,
  viewer,
  group,
  labels,
  restricted,
  extension,
  type Options,
} from '../../../shared/attachment-formats.ts';
import { readLocal } from '../../lib/local.ts';
import { Choice } from '../../ui/Choice.tsx';
import { FileText, FileArchive, FileCode, FileSpreadsheet, FileAudio, FileVideo, Image, File } from 'lucide-react';
import './attachments.css';

export const settings = (root: string): Options => ({
  ...defaults,
  ...readLocal('attachments:' + root, defaults),
});
export const encoded = (p: string) => p.split('/').map(encodeURIComponent).join('/');
export function FileIcon({ path }: { path: string }) {
  const k = group(path) || 'other',
    Icon = {
      document: FileText,
      archive: FileArchive,
      image: Image,
      code: FileCode,
      sheet: FileSpreadsheet,
      audio: FileAudio,
      video: FileVideo,
      other: File,
    }[k];
  return (
    <Icon
      size={21}
      color={
        {
          document: '#5284d4',
          archive: '#c99031',
          image: '#8673dc',
          sheet: '#319568',
          audio: '#c25988',
          video: '#d56853',
          code: '#388dab',
          other: 'currentColor',
        }[k]
      }
    />
  );
}
export function AssetPrefs({ o, set }: { o: Options; set: (o: Options) => void }) {
  return (
    <>
      <label>
        统一附件目录
        <input className="dt-input" value={o.folder} onChange={(e) => set({ ...o, folder: e.target.value })} />
      </label>
      <p>填写库内相对路径，如 Resources/Files。已有文件保留原位。附件管理页直接添加时使用此目录。</p>
      {(['single', 'total', 'count'] as const).map((k) => {
        const title = { single: '单个附件上限', total: '单次总大小', count: '单次文件数' }[k];
        return (
          <div key={k} className="att-row">
            {title}
            <Choice
              title={title}
              value={String(o[k])}
              options={Object.fromEntries(limits[k].map((x) => [x, x + (k === 'count' ? ' 个' : ' MiB')]))}
              change={(x) => set({ ...o, [k]: +x })}
            />
          </div>
        );
      })}
      <div className="att-row">
        同名文件
        <Choice
          title="同名文件"
          value={o.collision}
          change={(collision) => set({ ...o, collision })}
          options={{ rename: '自动重命名', ask: '询问', skip: '跳过' }}
        />
      </div>
      <div className="att-row">
        同类型重复内容
        <Choice
          title="重复内容"
          value={o.duplicate}
          change={(duplicate) => set({ ...o, duplicate })}
          options={{ ask: '检测并询问', reuse: '复用已有文件', copy: '不检测，保留副本' }}
        />
      </div>
      {Object.entries({
        images: '内嵌图片',
        audio: '内嵌音频',
        video: '内嵌视频',
        cards: '显示附件卡片',
        size: '显示大小',
        type: '显示类型',
        pdf: '内置 PDF 阅读器',
        office: '优先预览 DOCX 和 XLSX',
        text: '优先预览文本和表格',
        confirm: '外部打开前确认',
      }).map(([k, title]) => (
        <label key={k}>
          {title}
          <input
            type="checkbox"
            checked={!!o[k as keyof Options]}
            onChange={(e) => set({ ...o, [k]: e.target.checked })}
          />
        </label>
      ))}
      <p>大文件本地保存上限独立于预览、同步和导出限制。脚本、HTML、SVG 和宏工作簿禁止直接启动。</p>
    </>
  );
}
export async function sendFiles(root: string, note: string, files: File[]) {
  const o = settings(root),
    items = files.map(({ name, size }) => ({ name, size })),
    bad = errors(items, o);
  if (bad.length) throw Error(bad.join('\n'));
  const api = hostPlatform.desktop,
    id = await api.beginAssets(root, note, items, note ? readLocal('asset:' + root, 'Assets') : 'Assets', o);
  const ui = document.createElement('dialog'),
    label = document.createElement('p'),
    bar = document.createElement('progress'),
    cancel = document.createElement('button');
  ui.className = 'att-progress';
  bar.max = items.reduce((n, x) => n + x.size, 0) || 1;
  bar.value = 0;
  let aborted = false;
  cancel.textContent = '取消导入';
  cancel.onclick = () => {
    aborted = true;
  };
  ui.oncancel = (e) => {
    e.preventDefault();
    aborted = true;
  };
  ui.append(label, bar, cancel);
  document.body.append(ui);
  try {
    ui.showModal();
    for (const [i, f] of files.entries()) {
      for (let pos = 0; pos < f.size || !pos; pos += MiB) {
        if (aborted) throw Error('已取消导入');
        label.textContent =
          i + 1 + ' / ' + files.length + ' · ' + f.name + ' · ' + bytes(bar.value) + ' / ' + bytes(bar.max);
        const data = new Uint8Array(await f.slice(pos, pos + MiB).arrayBuffer());
        await api.assetChunk(id, i, data);
        bar.value += data.length;
      }
    }
    if (aborted) throw Error('已取消导入');
    label.textContent = '正在核对并保存附件…';
    cancel.disabled = true;
    return await api.finishAssets(id);
  } finally {
    ui.remove();
    await api.cancelAssets(id).catch(() => {});
  }
}
export function external(root: string, p: string) {
  if (restricted(p)) return Promise.reject(Error('此文件只允许预览或定位'));
  if (settings(root).confirm && !window.confirm('使用系统默认程序打开 ' + p + '？')) return Promise.resolve();
  return hostPlatform.attachments.openAttachment('root.md', encoded(p));
}
export function Player({ url, video, size }: { url: string; video: boolean; size: number }) {
  const Tag = video ? 'video' : 'audio';
  const [rate, speed] = useState(1);
  const buffered = bufferedMedia(url);
  const [requested, request] = useState('');
  const [source, setSource] = useState<{ url: string; src: string }>();
  const [error, fail] = useState('');
  const large = buffered && size > 96 * MiB;
  const deferred = buffered && size > 2 * MiB && requested !== url;
  useEffect(() => {
    if (!buffered || large || deferred) return;
    const controller = new AbortController();
    let blobURL = '';
    fail('');
    void loadMedia(url, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        blobURL = URL.createObjectURL(blob);
        setSource({ url, src: blobURL });
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(url);
      });
    return () => {
      controller.abort();
      if (blobURL) URL.revokeObjectURL(blobURL);
    };
  }, [url, buffered, large, deferred]);
  if (large) return <small>此媒体超过 96 MiB，请使用外部播放器打开。</small>;
  if (deferred)
    return (
      <button type="button" onClick={() => request(url)}>
        加载{video ? '视频' : '音频'} · {bytes(size)}
      </button>
    );
  if (buffered && error === url) return <small>媒体读取失败，请重新打开附件。</small>;
  const src = buffered ? (source?.url === url ? source.src : undefined) : url;
  if (!src) return <small>正在加载媒体…</small>;
  return (
    <span className="att-player">
      <Tag
        key={src}
        preload="metadata"
        controls
        src={src}
        onError={(e) => {
          e.currentTarget.nextElementSibling?.removeAttribute('hidden');
        }}
      />
      <small hidden>当前编码无法播放，请尝试外部打开。</small>
      {[-10, 10, 0].map((n) => (
        <button
          type="button"
          key={n}
          onClick={(e) => {
            const el = e.currentTarget.parentElement!.querySelector('audio,video') as HTMLMediaElement;
            if (n) el.currentTime = Math.max(0, el.currentTime + n);
            else {
              el.playbackRate = rate >= 2 ? 0.5 : rate + 0.25;
              speed(el.playbackRate);
            }
          }}
        >
          {n ? n + ' 秒' : rate + '×'}
        </button>
      ))}
    </span>
  );
}
export function Embedded({
  root,
  note,
  href,
  open,
  wiki = false,
}: {
  root: string;
  note: string;
  href: string;
  open: (href: string) => void;
  wiki?: boolean;
}) {
  const o = settings(root),
    [data, set] = useState<{ url?: string; size: number }>();
  const segments = wiki ? [] : note.split('/').slice(0, -1);
  let path = '';
  try {
    for (const part of decodeURIComponent(href).split('/')) {
      if (part === '..') {
        if (!segments.length) throw Error();
        segments.pop();
      } else if (part && part !== '.') segments.push(part);
    }
    path = segments.join('/');
  } catch {}
  const k = viewer(path),
    play = (k === 'audio' || k === 'video') && o[k];
  const [actual, resolve] = useState('');
  useEffect(() => {
    let alive = true;
    set(undefined);
    resolve('');
    void (async () => {
      let target = path;
      if (wiki) {
        const all = (await hostPlatform.knowledge.catalog(root, false)).files.filter(
          (f) => f.path === path || f.path.endsWith('/' + path),
        );
        const match = all.find((f) => f.path === path) ?? (all.length === 1 ? all[0] : undefined);
        if (!match) return;
        target = match.path;
      }
      if (alive) resolve(target);
      const info = await hostPlatform.attachments.assetView(root, target, !play);
      if (alive) set(info);
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [root, path, play, wiki]);
  const name = path.split('/').pop();
  return (
    <span className="att-embed">
      {data?.url && <Player url={data.url} size={data.size} video={k === 'video'} />}
      {wiki && actual && k === 'image' && o.images && <Thumb path={actual} />}
      <button
        type="button"
        className={o.cards ? 'att-card' : 'att-link'}
        onClick={() => {
          if (!wiki) open(href);
          else if (actual) open('../'.repeat(note.split('/').length - 1) + encoded(actual));
        }}
      >
        {o.cards && <FileIcon path={path} />}
        <span>
          {name}
          {o.cards && (
            <small>
              {o.type && extension(path).toUpperCase()} {o.size && data && bytes(data.size)}
              {wiki && !actual ? ' · 请核对路径或重名文件' : ''}
            </small>
          )}
        </span>
      </button>
    </span>
  );
}
export function Thumb({ path }: { path: string }) {
  const [url, set] = useState<string | null>();
  useEffect(() => {
    let alive = true;
    void hostPlatform.attachments
      .image('root.md', encoded(path))
      .then((x) => {
        if (alive) set(x);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [path]);
  return url ? <img className="att-thumb" src={url} alt={path} /> : null;
}
