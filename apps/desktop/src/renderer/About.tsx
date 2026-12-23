import { useEffect, useState } from 'react';
import { diagnostics, type Info, type Latest } from '../shared/release.ts';
import { useLocal } from './local.ts';
export default function About({ dirty }: { dirty: boolean }) {
  const [notices, setNotices] = useState('');
  const [info, show] = useState<Info>(),
    [target, type] = useState(''),
    [digest, setDigest] = useState(''),
    [result, set] = useState<Latest>(),
    [message, tell] = useState(''),
    [pending, lock] = useState(false);
  const [ignored, ignore] = useLocal('ignore-version', '');
  useEffect(() => {
    void window.desktop
      .about()
      .then(show)
      .catch(() => tell('无法读取版本信息，请重新打开设置'));
  }, []);
  async function check() {
    lock(true);
    tell('正在读取指定清单…');
    set(undefined);
    try {
      const data = await window.desktop.updateInfo(target.trim());
      set(data);
      setDigest(data.sha256 ?? '');
      tell(
        !data.newer
          ? '该来源未提供更新版本。'
          : data.version === ignored
            ? '已忽略版本 ' + ignored
            : '发现版本 ' + data.version + '。请在可信渠道手动获取，保留原程序。',
      );
    } catch (e) {
      tell((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function exportDiagnostics() {
    if (!info) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(diagnostics(info), null, 2)], { type: 'application/json' }),
    );
    a.download = 'DotTask-environment.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  return (
    <article className="dt-about">
      <h3>
        DotTask {info?.version} · Windows {info?.arch}
      </h3>
      <p>
        本地 Markdown 笔记与任务管理。支持安装版与便携版。右键标签页可恢复最近关闭的文件，布局管理移至「设置 → 外观与编辑 → 工作区」。
      </p>
      {info && (
        <>
          <p>
            Electron {info.electron} · Chromium {info.chrome} · Node {info.node}
          </p>
          <details onToggle={event => {
            if (event.currentTarget.open && !notices) {
              import('../../../../docs/licenses/THIRD-PARTY-NOTICES.txt?raw')
                .then(module => setNotices(module.default))
                .catch(() => tell('无法读取第三方许可，请查看程序目录中的 THIRD-PARTY-NOTICES.txt'));
            }
          }}>
            <summary>第三方组件许可</summary>
            <pre tabIndex={0} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'40vh',overflow:'auto'}}>{notices || '正在读取…'}</pre>
          </details>
          <details>
            <summary>程序与配置位置</summary>
            <p>{info.program}</p>
            <p>{info.profile}</p>
            <p>笔记保存在你选择的库目录，切换或卸载前请单独备份。</p>
          </details>
          <p>{info.upgrade}</p>
          <p className={dirty || info.pending ? 'warning' : ''}>
            {dirty || info.pending
              ? '检测到未保存修改、恢复记录或写入工作，请先处理。'
              : '当前检查未发现待处理草稿。'}
          </p>
          <p>
            升级前保存并完全退出。备份库和配置，保留原程序路径。回退请使用旧程序和升级前的两个副本。旧版可能忽略新增设置。
          </p>
          <details>
            <summary>发布说明、许可与反馈</summary>
            <p>
              Windows 版未签名，DotTask 自有代码采用 MIT 许可。随包附有 RELEASE.txt、THIRD-PARTY-NOTICES.txt 及
              Electron 和 Chromium 声明。
            </p>
            <p>
              反馈时请描述操作步骤、预期和实际结果。可导出仅含版本及运行环境的诊断文件。尚未配置公共反馈地址。
            </p>
          </details>
          <button className="button" onClick={exportDiagnostics}>
            导出反馈诊断
          </button>
        </>
      )}
      <h3>手动检查更新</h3>
      <p>未预设发布源。仅点击检查时访问下方 HTTPS 地址，地址不保存。此功能只显示版本，不下载、不安装。</p>
      <input
        type="url"
        aria-label="版本清单地址"
        value={target}
        placeholder="可信的 HTTPS JSON 清单地址"
        onChange={(e) => {
          type(e.target.value);
          set(undefined);
          setDigest('');
          tell('');
        }}
      />
      <div className="dt-row">
        <button className="button" disabled={pending} onClick={check}>
          检查更新
        </button>
        {result?.newer && (
          <button
            className="button"
            onClick={() => {
              ignore(result.version === ignored ? '' : result.version);
              tell('忽略选项已更新');
            }}
          >
            {result.version === ignored ? '取消忽略' : '忽略此版本'}
          </button>
        )}
      </div>
      <h3>核对安装包或 ZIP</h3>
      <p>请从独立可信渠道核对 SHA-256。内容一致仍需核实发布者。</p>
      <input
        aria-label="SHA-256"
        placeholder="64 位 SHA-256"
        value={digest}
        onChange={(e) => setDigest(e.target.value.trim())}
      />
      <button
        className="button"
        disabled={pending || !/^[a-f0-9]{64}$/i.test(digest)}
        onClick={async () => {
          lock(true);
          try {
            const ok = await window.desktop.verifyFile(digest);
            tell(ok === null ? '已取消' : ok ? '文件摘要一致。' : '校验失败，请勿安装。原程序未改动。');
          } catch {
            tell('文件读取失败，请重试。');
          } finally {
            lock(false);
          }
        }}
      >
        选择并校验
      </button>
      <p role="status">{message}</p>
    </article>
  );
}
