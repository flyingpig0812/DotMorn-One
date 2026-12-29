// The clipboard carries a normal Markdown link. Only links copied in this
// window and vault are rebased, without exposing an absolute local path.
let copied: { root: string; file: string; text: string; marker: string } | undefined;

export function attachmentLink(file: string, note = '', caption?: string) {
  const source = note.split('/').slice(0, -1);
  const target = file.split('/');
  let common = 0;
  while (common < source.length && source[common] === target[common]) common++;
  const label = (caption ?? target.at(-1)!).replace(/[\\[\]]/g, '\\$&');
  const href = '../'.repeat(source.length - common) + target.slice(common)
    .map((part) => encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29'))
    .join('/');
  return '[' + label + '](' + href + ')';
}

export async function copyAttachmentLink(root: string, file: string) {
  const text = attachmentLink(file);
  const clipboard = navigator.clipboard;
  if (typeof ClipboardItem !== 'undefined' && clipboard.write) {
    const marker = crypto.randomUUID();
    const span = document.createElement('span');
    span.dataset.dotmornAttachment = marker;
    span.textContent = text;
    try {
      await clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([span.outerHTML], { type: 'text/html' }),
      })]);
      copied = { root, file, text, marker };
      return;
    } catch {
      // Some webviews only support writing plain text.
    }
  }
  await clipboard.writeText(text);
  copied = { root, file, text, marker: '' };
}

export function pastedAttachmentLink(data: DataTransfer, root: string | undefined, note: string) {
  if (!copied || copied.root !== root || data.getData('text/plain') !== copied.text) return;
  if (copied.marker && !data.getData('text/html').includes(copied.marker)) return;
  if (!copied.marker && data.types.some((type) => type !== 'text/plain')) return;
  return attachmentLink(copied.file, note);
}
