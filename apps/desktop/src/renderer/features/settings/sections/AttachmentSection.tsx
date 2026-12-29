import { tr } from '../../../../i18n/index.ts';
import { Choice } from '../../../ui/Choice.tsx';
import { AssetPrefs } from '../../attachments/attachment-ui.tsx';
import { type SettingsProps } from '../settingsModel.ts';
import type { SettingsDraftModel } from '../useSettingsDraft.ts';

type Props = { props: SettingsProps; settingsDraftModel: SettingsDraftModel };
export function AttachmentSection({ props, settingsDraftModel }: Props) {
  const { root } = props;
  const { assetRule, rule, assetOpts, compress, compressSet, opts } = settingsDraftModel;
  return (
    <>
      {root ? (
        <>
          {root && (
            <>
              <div className="att-row">
                {tr('settings.newAttachmentLocation')}
                <Choice
                  title={tr('settings.newAttachmentLocation')}
                  value={assetRule}
                  change={rule}
                  options={{ Assets: '统一目录', here: '笔记所在目录', named: '同名子目录' }}
                />
              </div>
              <p>
                {tr('settings.example')}{' '}
                {assetRule === 'Assets'
                  ? assetOpts.folder + tr('settings.screenshotPng')
                  : assetRule === 'named'
                    ? tr('settings.dailyTodayAssetsScreenshotPng')
                    : tr('settings.dailyScreenshotPng')}{' '}
                {tr('settings.existingAttachmentsStayInPlace')}
              </p>
              <label>
                {tr('settings.chooseImageCompressionBeforePasting')}
                <input type="checkbox" checked={compress} onChange={(e) => compressSet(e.target.checked)} />
              </label>
            </>
          )}
          <AssetPrefs o={assetOpts} set={opts} />
        </>
      ) : (
        <p>{tr('background.openAVaultFirst')}</p>
      )}
    </>
  );
}
