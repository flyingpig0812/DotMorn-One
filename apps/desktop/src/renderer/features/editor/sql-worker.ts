import { sqlLayout } from '../../../shared/sql-layout.ts';
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ code: sqlLayout(data.input, data.language) });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
