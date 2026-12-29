import { useCallback, useEffect, useRef, useState } from 'react';
import { fileAssociations } from '../../../../../platform/fileAssociations.ts';
import type {
  AssociationAction,
  AssociationStatus,
  FileType,
} from '../../../../../shared/file-associations.ts';
import { registration } from '../../../../../shared/file-associations.ts';

export function useFileAssociations() {
  const [status, setStatus] = useState<AssociationStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const active = useRef(false);

  const run = useCallback(async (action: AssociationAction = 'status', ext?: FileType) => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await fileAssociations(action, ext);
      setStatus(result);
      if (action === 'settings') {
        setMessage('请在 Windows 设置中选择默认应用，返回后将自动检测。');
      } else if (action === 'default') {
        if (result.system === 'windows') {
          setMessage('请在系统设置中选择 .' + ext + ' 的默认应用。若未跳转，请打开「应用 → 默认应用」。');
        } else if (!result.entries.find((row) => row.ext === ext)?.isDefault) {
          setError('尚未检测到更改。请重新检测或从文件属性中选择打开方式。');
        } else setMessage('已将 .' + ext + ' 的默认应用改为 DotMorn One。');
      } else if (action === 'unregister') {
        if (result.canRemove) setError('仍存在注册记录，请重新检测。');
        else setMessage('已撤销当前实例的注册。请在系统中核对默认应用。');
      } else if (action !== 'status') {
        if (registration(result) === '已注册') setMessage('已注册为候选应用。默认打开方式由系统管理。');
        else setError('注册尚未完成，请重新检测系统状态。');
      }
    } catch (e) {
      setError(String((e as { message?: string })?.message || e || '无法读取系统关联'));
      if (action === 'status') setStatus(undefined);
      else setStatus(await fileAssociations('status').catch(() => undefined));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const refresh = () => void run();
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [run]);
  return { status, busy, message, error, run };
}
