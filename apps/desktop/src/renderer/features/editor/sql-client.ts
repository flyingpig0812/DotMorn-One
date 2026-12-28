import Worker from './sql-worker.ts?worker&inline';
export default function sql(input: string, language: string, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker();
    const stop = () => {
      worker.terminate();
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      stop();
      reject(Error('已停止格式化'));
    };
    const timer = setTimeout(cancel, 8000);
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel);
    worker.onerror = () => {
      stop();
      reject(Error('无法加载 SQL 工具，请重试'));
    };
    worker.onmessage = ({ data }) => {
      stop();
      data.error ? reject(Error(data.error)) : resolve(data.code);
    };
    worker.postMessage({ input, language });
  });
}
