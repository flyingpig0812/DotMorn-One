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
  const refreshOnReturn = useRef(false);

  const run = useCallback(async function run(action: AssociationAction = 'status', ext?: FileType) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await fileAssociations(action, ext);
      setStatus(result);
      if (action === 'settings') {
        setMessage('若未跳转，请按 Win + I 打开「应用 → 默认应用」，搜索 DotMorn One。');
      } else if (action === 'default') {
        if (result.system === 'windows') {
          setMessage('若未进入 DotMorn One 专页，请在「应用 → 默认应用」中搜索 .' + ext + '。');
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
      // The recovery read below already rechecks the state. Keep the launch error visible.
      refreshOnReturn.current = false;
      setError(String((e as { message?: string })?.message || e || '无法读取系统关联'));
      if (action === 'status') setStatus(undefined);
      else setStatus(await fileAssociations('status').catch(() => undefined));
    } finally {
      active.current = false;
      if (refreshOnReturn.current) {
        refreshOnReturn.current = false;
        void run();
      } else setBusy(false);
    }
  }, []);
  useEffect(() => {
    // Focus can return before the native launch request resolves. Coalesce
    // these events into one fresh read instead of dropping them as busy.
    const refresh = () => {
      if (active.current) refreshOnReturn.current = true;
      else void run();
    };
    void run();
    window.addEventListener('focus', refresh);
    return () => {
      refreshOnReturn.current = false;
      window.removeEventListener('focus', refresh);
    };
  }, [run]);
  return { status, busy, message, error, run };
}
