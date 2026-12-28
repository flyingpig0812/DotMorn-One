import { downloadJson } from '../../lib/download.ts';
import { boot } from '../../../platform/boot.ts';
import { rustNotices } from '../../../platform/profiles.ts';
import { platform as hostPlatform } from '../../../platform/index.ts';
import { UpdateProgress } from './UpdateDialog.tsx';
import { useEffect, useState } from 'react';
import { diagnostics, type Info } from '../../../shared/release.ts';

export default function About({ dirty, network }: { dirty: boolean; network: () => void }) {
  const [notices, setNotices] = useState('');
  const [info, show] = useState<Info>(),
    [digest, setDigest] = useState(''),
    [message, tell] = useState(''),
    [pending, lock] = useState(false);
  useEffect(() => {
    void hostPlatform.desktop
      .about()
      .then(show)
      .catch(() => tell('无法读取版本信息，请重新打开设置'));
  }, []);
  function exportDiagnostics() {
    if (!info) return;
    downloadJson(diagnostics(info), 'DotMorn-One-environment.json');
  }
  return (
    <article className="dt-about">
      <h3>
        DotMorn One {info?.version} ·{' '}
        {(
          {
            win32: 'Windows',
            windows: 'Windows',
            darwin: 'macOS',
            macos: 'macOS',
            linux: 'Linux',
            android: 'Android',
            ios: 'iOS',
          } as Record<string, string>
        )[info?.platform || ''] || info?.platform}{' '}
        {info?.arch === 'x86_64' ? 'x64' : info?.arch}
      </h3>
      <p>本地 Markdown 笔记与任务管理。右键标签页可恢复最近关闭的文件，布局管理移至「设置 → 工作区布局」。</p>
      {!boot || boot.os === 'windows' || boot.os === 'linux' ? (
        <UpdateProgress network={network} />
      ) : (
        <p>请通过安装本应用的分发渠道获取当前平台的更新。</p>
      )}
      {info && (
        <>
          <p>Tauri 2 · WebView {info.chrome}</p>
          <details
            onToggle={(event) => {
              if (event.currentTarget.open && !notices) {
                import('../../../../../../docs/licenses/THIRD-PARTY-NOTICES.txt?raw')
                  .then(async (module) => setNotices(module.default + (await rustNotices())))
                  .catch(() => tell('无法读取第三方许可，请查看程序目录中的 THIRD-PARTY-NOTICES.txt'));
              }
            }}
          >
            <summary>第三方组件许可</summary>
            <pre
              tabIndex={0}
              style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '40vh', overflow: 'auto' }}
            >
              {notices || '正在读取…'}
            </pre>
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
              DotMorn One 自有代码采用 MIT 许可。第三方依赖遵循各自的许可，可展开上方的「第三方组件许可」查看。
            </p>
            <p>
              反馈时请描述操作步骤、预期和实际结果。可导出仅含版本及运行环境的诊断文件。可在 GitHub Issues
              提交反馈。
            </p>
          </details>
          <button className="button" onClick={exportDiagnostics}>
            导出反馈诊断
          </button>
        </>
      )}
      <details>
        <summary>高级选项 · 手动核对安装包或 ZIP</summary>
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
              const ok = await hostPlatform.updates.verifyFile(digest);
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
      </details>
    </article>
  );
}
