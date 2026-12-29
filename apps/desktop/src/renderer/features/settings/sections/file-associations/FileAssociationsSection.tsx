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
  const current = isDefault ? 'DotMorn One' : !detected ? '检测失败' : defaultApp || '未设置';
  const label = associationLabel(entry);
  return (
    <li>
      <img src={icons[ext]} width="36" height="36" alt="" />
      <div className="assoc-info">
        <strong>{typeNames[ext]}</strong> <code>.{ext}</code>
        <div title={current}>默认应用　{current}</div>
      </div>
      <div className="assoc-end">
        {state === 'registered' && !isDefault && !disabled ? (
          <button
            className="button"
            aria-label={typeNames[ext] + (windows ? '前往设置' : '设为默认')}
            onClick={choose}
          >
            {windows ? (
              <>
                前往设置 <ExternalLink size={13} />
              </>
            ) : (
              '设为默认'
            )}
          </button>
        ) : (
          <span className={isDefault && state === 'registered' ? 'assoc-ok' : 'assoc-note'}>
            {isDefault && state === 'registered' && <CheckCircle2 size={15} />}
            {label}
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
        <p>选择双击文件时使用的应用。注册只会添加打开方式。</p>
        <button className="button" disabled={busy} onClick={() => void run()}>
          <RefreshCw size={14} />
          重新检测
        </button>
      </div>
      {status && (
        <>
          <div className="assoc-system">
            <div className="assoc-top">
              <strong>系统集成 · {editionNames[status.edition]}</strong>
              <span className={summary === '已注册' ? 'assoc-ok' : 'assoc-note'}>{summary}</span>
            </div>
            <p>{status.message}</p>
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
                  {missing ? '注册打开方式' : '修复文件关联'}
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
                  撤销注册
                </button>
              )}
            </div>
          </div>
          <h3>默认打开方式</h3>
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
              打开系统默认应用设置 <ExternalLink size={14} />
            </button>
          )}
          <p className="assoc-tip">
            系统操作确认后立即生效，取消或重置偏好不会撤销。
            {windows
              ? '请在 Windows 设置中完成选择，返回后自动检测。'
              : '文件图标与名称由桌面环境和图标主题决定。'}
          </p>
        </>
      )}
      <div role="status">{busy ? '正在检查系统关联…' : message}</div>
      {error && <p role="alert">{error}</p>}
      {pending && (
        <ConfirmDialog
          cancel={() => setPending(undefined)}
          accept={() => {
            setPending(undefined);
            void run(pending.action, pending.ext);
          }}
        >
          {pending.description}
        </ConfirmDialog>
      )}
    </div>
  );
}
