import { findText } from '../../../shared/writing.ts';
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ hits: findText(data.text, data.options, data.from, data.to) });
  } catch (e) {
    self.postMessage({ error: e instanceof SyntaxError ? '正则表达式无效' : (e as Error).message });
  }
};
