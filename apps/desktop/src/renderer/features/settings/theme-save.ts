import type { Theme } from '../../../shared/theme.ts';

// The shell can run separate IPC writes concurrently. Serialize them at the
// shared desktop entry point, coalescing choices that have not started yet.
export function createThemeWriter(write: (value: Theme) => Promise<void>) {
  let latest = 0;
  let tail = Promise.resolve();
  function save(value: Theme) {
    const id = ++latest;
    const next = tail.then(async () => {
      if (id !== latest) return;
      try {
        await write(value);
      } catch (error) {
        // A failed older preference must neither poison the next write nor
        // announce a failure once the user has made a newer choice.
        if (id === latest) throw error;
      }
    });
    tail = next.catch(() => {});
    return next;
  }
  async function flush() {
    // A system colour change can arrive while an earlier write is pending.
    let pending;
    do {
      pending = tail;
      await pending;
    } while (pending !== tail);
  }
  return { save, flush };
}
