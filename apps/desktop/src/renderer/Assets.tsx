import { useEffect, useMemo, useState } from 'react';
import type { Catalog } from '../shared/library.ts';
import { attachmentType } from '../shared/file-management.ts';
import { inspectImage } from './image-tools.ts';
export default function Assets({
  root,
  open,
}: {
  root: string;
  open: (path: string, line?: number, card?: string) => void;
}) {
  const [data, load] = useState<Catalog>(),
    [err, error] = useState(''),
    [rev, reload] = useState(0),
    [q, filter] = useState(''),
    [kind, setKind] = useState(''),
    [order, sort] = useState('size'),
    [size, min] = useState(0),
    [since, date] = useState(''),
    [refs, count] = useState(''),
    [limit, more] = useState(50);
  const [preview, view] = useState<{ file: string; data?: string }>(),
    [message, tell] = useState('');
  async function previewImage(file: string) {
    view({ file });
    tell('');
    const url = await window.desktop
      .image('root.md', file.split('/').map(encodeURIComponent).join('/'))
      .catch(() => null);
    view((current) => (current?.file === file ? { file, data: url || '' } : current));
  }
  useEffect(() => {
    view(undefined);
    tell('');
  }, [root, rev, q, kind, order, size, since, refs]);
  useEffect(() => {
    let live = true;
    load(undefined);
    error('');
    window.desktop
      .catalog(root, true)
      .then((d) => live && load(d))
      .catch((e) => live && error(e.message));
    return () => {
      live = false;
    };
  }, [root, rev]);
  const rows = useMemo(
    () =>
      data?.files
        .filter((f) => {
          const type = attachmentType(f.path);
          return (
            type &&
            (!kind || type === kind || (kind === 'pdf' && /\.pdf$/i.test(f.path))) &&
            f.path.toLowerCase().includes(q.toLowerCase()) &&
            f.size >= size * 1024 &&
            (!since || f.modified >= Date.parse(since + 'T00:00')) &&
            (!refs || (refs === 'same' ? !!f.same : refs === 'used' ? !!f.refs.length : !f.refs.length))
          );
        })
        .sort((a, b) =>
          order === 'time'
            ? b.modified - a.modified
            : order === 'refs'
              ? b.refs.length - a.refs.length
              : b.size - a.size,
        ) ?? [],
    [data, q, kind, order, size, since, refs],
  );
  const groups = new Set<string>();
  let extra = 0;
  for (const f of rows)
    if (f.same && !groups.has(f.same[0])) {
      groups.add(f.same[0]);
      extra += f.size * (f.same.length - 1);
    }
  return (
    <section className="dt-page">
      <h2>附件管理</h2>
      <div className="dt-row">
        <input
          className="dt-input"
          placeholder="文件名或路径"
          value={q}
          onChange={(e) => filter(e.target.value)}
        />
        <select aria-label="附件类型" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">全部类型</option>
          <option value="image">图片</option>
          <option value="pdf">PDF</option>
          <option value="document">文档</option>
        </select>
        <select aria-label="引用情况" value={refs} onChange={(e) => count(e.target.value)}>
          <option value="">所有引用</option>
          <option value="used">已引用</option>
          <option value="unused">未引用候选</option>
          <option value="same">相同内容</option>
        </select>
        <select aria-label="附件排序" value={order} onChange={(e) => sort(e.target.value)}>
          <option value="size">最大在前</option>
          <option value="time">最近修改</option>
          <option value="refs">引用最多</option>
        </select>
        <button onClick={() => reload((n) => n + 1)}>重新检查</button>
      </div>
      <div className="dt-row">
        <label>
          最小 KiB{' '}
          <input
            className="dt-input"
            type="number"
            style={{ width: 80 }}
            min={0}
            value={size}
            onChange={(e) => min(+e.target.value)}
          />
        </label>
        <label>
          修改自{' '}
          <input className="dt-input" type="date" value={since} onChange={(e) => date(e.target.value)} />
        </label>
      </div>
      {!data ? (
        <p>{err || '正在检查库内文件与引用…'}</p>
      ) : (
        <>
          <p className="dt-note">
            {rows.length} 个附件 · {groups.size} 组重复内容，重复占用约 {Math.ceil(extra / 1024)} KiB ·
            仅列出候选，不删除文件
          </p>
          {!!data.uncertain.length && (
            <details>
              <summary>有 {data.uncertain.length} 个来源未能完整识别，请人工核对</summary>
              {data.uncertain.join('、')}
            </details>
          )}
          {message && <p role="alert">{message}</p>}
          <div className="dt-list">
            {rows.slice(0, limit).map((f) => (
              <div key={f.path}>
                <div className="dt-row">
                  <strong>{f.path}</strong>
                  <span className="dt-note">
                    {Math.ceil(f.size / 1024)} KiB · {new Date(f.modified).toLocaleDateString()}
                  </span>
                  <button onClick={() => open(f.path)}>打开</button>
                  {attachmentType(f.path) === 'image' && (
                    <button
                      onClick={() => (preview?.file === f.path ? view(undefined) : void previewImage(f.path))}
                    >
                      {preview?.file === f.path ? '收起预览' : '图片预览'}
                    </button>
                  )}
                  <button
                    onClick={() =>
                      void window.desktop.fileTool(root, f.path, 'reveal').catch((e) => tell(e.message))
                    }
                  >
                    打开所在文件夹
                  </button>
                </div>
                {preview?.file === f.path &&
                  (preview.data ? (
                    <img
                      className="asset-thumbnail"
                      onClick={(e) => inspectImage(e.currentTarget)}
                      alt={f.path}
                      src={preview.data}
                    />
                  ) : (
                    <p>{preview.data === undefined ? '正在读取图片…' : '此图暂时无法预览'}</p>
                  ))}
                {f.issue ||
                  (!f.refs.length
                    ? data.uncertain.length
                      ? '待核对'
                      : '未发现已识别引用'
                    : f.refs.map((r, i) => (
                        <button key={i} onClick={() => open(r.file, r.line, r.card)}>
                          {r.file} · {r.card ? '卡片 ' + r.card : '第 ' + r.line + ' 行'}
                        </button>
                      )))}
                {f.same && (
                  <p className="dt-note">相同内容　{f.same.filter((x) => x !== f.path).join('、')}</p>
                )}
              </div>
            ))}
          </div>
          {limit < rows.length && <button onClick={() => more(limit + 50)}>继续显示</button>}
        </>
      )}
    </section>
  );
}
