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
                新附件目录
                <Choice
                  title="新附件目录"
                  value={assetRule}
                  change={rule}
                  options={{ Assets: '统一目录', here: '笔记所在目录', named: '同名子目录' }}
                />
              </div>
              <p>
                例如　
                {assetRule === 'Assets'
                  ? assetOpts.folder + '/截图.png'
                  : assetRule === 'named'
                    ? '日记/今天.assets/截图.png'
                    : '日记/截图.png'}{' '}
                · 已有附件保留原位
              </p>
              <label>
                粘贴前选择图片压缩
                <input type="checkbox" checked={compress} onChange={(e) => compressSet(e.target.checked)} />
              </label>
            </>
          )}
          <AssetPrefs o={assetOpts} set={opts} />
        </>
      ) : (
        <p>请先打开笔记库</p>
      )}
    </>
  );
}
