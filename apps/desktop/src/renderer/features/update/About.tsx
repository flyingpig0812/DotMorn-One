import { tr, uiLabel, uiMessage } from '../../../i18n/index.ts';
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
      <p>{tr('update.localMarkdownNotesAndTasksRightClick')}</p>
      {!boot || boot.os === 'windows' || boot.os === 'linux' ? (
        <UpdateProgress network={network} />
      ) : (
        <p>{tr('update.useTheOriginalDistributionChannelToUpdate')}</p>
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
            <summary>{tr('update.thirdPartyLicenses')}</summary>
            <pre
              tabIndex={0}
              style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '40vh', overflow: 'auto' }}
            >
              {notices || tr('database.reading')}
            </pre>
          </details>
          <details>
            <summary>{tr('update.applicationAndProfileLocations')}</summary>
            <p>{info.program}</p>
            <p>{uiMessage(info.profile)}</p>
            <p>{tr('update.notesLiveInYourVaultBackUp')}</p>
          </details>
          <p>{uiLabel(info.upgrade)}</p>
          <p className={dirty || info.pending ? 'warning' : ''}>
            {dirty || info.pending
              ? tr('update.unsavedChangesRecoveryEntriesOrWritesDetected')
              : tr('update.noPendingDraftsFound')}
          </p>
          <p>
            {tr('update.saveAndQuitBeforeUpgradingBackUp')}
          </p>
          <details>
            <summary>{tr('update.releaseNotesLicenseFeedback')}</summary>
            <p>
              {tr('update.dotmornOneIsLicensedUnderMitDependencies')}
            </p>
            <p>
              {tr('update.includeStepsExpectedAndActualResultsIn')}
            </p>
          </details>
          <button className="button" onClick={exportDiagnostics}>
            {tr('update.exportDiagnostics')}
          </button>
        </>
      )}
      <details>
        <summary>{tr('update.advancedVerifyAPackageOrZipManually')}</summary>
        <p>{tr('update.checkSha256AgainstAnIndependentTrusted')}</p>
        <input
          aria-label="SHA-256"
          placeholder={tr('update.item64CharacterSha256')}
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
          {tr('update.selectAndVerify')}
        </button>
        <p role="status">{uiMessage(message)}</p>
      </details>
    </article>
  );
}
