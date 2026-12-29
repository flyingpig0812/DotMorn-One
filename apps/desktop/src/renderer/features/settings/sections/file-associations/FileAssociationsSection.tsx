import { tr, uiLabel, uiMessage } from '../../../../../i18n/index.ts';
import { useState } from 'react';
import { ExternalLink, RefreshCw, CheckCircle2 } from 'lucide-react';
import { ConfirmDialog } from '../../../../ui/ConfirmDialog.tsx';
import {
  associationLabel,
  editionNames,
  registration,
  typeNames,
  type AssociationAction,
  type AssociationEntry,
  type FileType,
} from '../../../../../shared/file-associations.ts';
import { useFileAssociations } from './useFileAssociations.ts';
import markdown from '../../../../../../src-tauri/icons/file-types/source/markdown.svg';
import canvas from '../../../../../../src-tauri/icons/file-types/source/canvas.svg';
import base from '../../../../../../src-tauri/icons/file-types/source/base.svg';
import './file-associations.css';

const icons = { md: markdown, canvas, base };
type Prompt = { action: AssociationAction; description: string; ext?: FileType };

function AssociationItem({
  entry,
  windows,
  disabled,
  choose,
}: {
  entry: AssociationEntry;
  windows: boolean;
  disabled: boolean;
  choose: () => void;
}) {
  const { ext, state, isDefault, detected, defaultApp } = entry;
  const current = isDefault ? 'DotMorn One' : !detected ? uiLabel('检测失败') : defaultApp || uiLabel('未设置');
  const label = associationLabel(entry);
  return (
    <li>
      <img src={icons[ext]} width="36" height="36" alt="" />
      <div className="assoc-info">
        <strong>{uiLabel(typeNames[ext])}</strong> <code>.{ext}</code>
        <div title={current}>{tr('settings.defaultApp')}　{current}</div>
      </div>
      <div className="assoc-end">
        {state === 'registered' && !isDefault && !disabled ? (
          <button
            className="button"
            aria-label={uiLabel(typeNames[ext]) + ' ' + (windows ? tr('settings.openSettings') : tr('settings.setAsDefault'))}
            onClick={choose}
          >
            {windows ? (
              <>
                {tr('settings.openSettings')} <ExternalLink size={13} />
              </>
            ) : (
              tr('settings.setAsDefault')
            )}
          </button>
        ) : (
          <span className={isDefault && state === 'registered' ? 'assoc-ok' : 'assoc-note'}>
            {isDefault && state === 'registered' && <CheckCircle2 size={15} />}
            {uiLabel(label)}
          </span>
        )}
      </div>
    </li>
  );
}

export default function FileAssociationsSection() {
  const { status, busy, error, message, run } = useFileAssociations();
  const [pending, setPending] = useState<Prompt>();
  const windows = status?.system === 'windows';
  const summary = status && registration(status);
  const missing = summary === '未注册';
  const settings = (ext: FileType) => {
    if (windows) void run('default', ext);
    else
      setPending({
        action: 'default',
        ext,
        description: '将 DotMorn One 设为此用户所有 .' + ext + ' 文件的默认应用？可以在系统文件属性中更改。',
      });
  };
  return (
    <div className="file-associations" aria-busy={busy}>
      <div className="assoc-top">
        <p>{tr('settings.chooseWhichAppOpensFilesOnDouble')}</p>
        <button className="button" disabled={busy} onClick={() => void run()}>
          <RefreshCw size={14} />
          {tr('mcp.recheck')}
        </button>
      </div>
      {status && (
        <>
          <div className="assoc-system">
            <div className="assoc-top">
              <strong>{tr('settings.systemIntegration')} {uiLabel(editionNames[status.edition])}</strong>
              <span className={summary === '已注册' ? 'assoc-ok' : 'assoc-note'}>{uiLabel(summary ?? '')}</span>
            </div>
            <p>{uiMessage(status.message)}</p>
            <div className="assoc-actions">
              {status.canRegister && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    setPending({
                      action: missing ? 'register' : 'repair',
                      description:
                        '为当前用户' +
                        (missing ? '注册' : '修复') +
                        '三种文件的打开方式与图标？不会主动更改默认应用。',
                    })
                  }
                >
                  {missing ? tr('settings.registerFileTypes') : tr('settings.repairAssociations')}
                </button>
              )}
              {status.canRemove && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    setPending({
                      action: 'unregister',
                      description:
                        '撤销此安装实例的文件关联？若它是默认应用，下次打开文件时系统可能要求重新选择。笔记文件会保留。',
                    })
                  }
                >
                  {tr('settings.unregister')}
                </button>
              )}
            </div>
          </div>
          <h3>{tr('settings.defaultApps')}</h3>
          <ul>
            {status.entries.map((entry) => (
              <AssociationItem
                key={entry.ext}
                entry={entry}
                windows={windows}
                disabled={busy || status.edition === 'dev'}
                choose={() => settings(entry.ext)}
              />
            ))}
          </ul>
          {windows && status.edition !== 'dev' && (
            <button className="button" disabled={busy} onClick={() => void run('settings')}>
              {tr('settings.openSystemDefaultApps')} <ExternalLink size={14} />
            </button>
          )}
          <p className="assoc-tip">
            {tr('settings.confirmedSystemChangesApplyImmediatelyAndCannot')}
            {windows
              ? tr('settings.selectADefaultAppInWindowsSettings')
              : tr('settings.fileIconsAndLabelsDependOnThe')}
          </p>
        </>
      )}
      <div role="status">{busy ? tr('settings.checkingFileAssociations') : uiMessage(message)}</div>
      {error && <p role="alert">{uiMessage(error)}</p>}
      {pending && (
        <ConfirmDialog
          cancel={() => setPending(undefined)}
          accept={() => {
            setPending(undefined);
            void run(pending.action, pending.ext);
          }}
        >
          {uiMessage(pending.description)}
        </ConfirmDialog>
      )}
    </div>
  );
}
