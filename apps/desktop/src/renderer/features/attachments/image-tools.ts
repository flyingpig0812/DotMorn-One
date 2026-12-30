import { tr, uiLabel } from '../../../i18n/index.ts';
export function inspectImage(image: HTMLImageElement) {
  const owner = image.ownerDocument,
    dialog = owner.createElement('dialog'),
    copy = image.cloneNode() as HTMLImageElement;
  dialog.className = 'inspect-image';
  dialog.ariaLabel = tr('files.imagePreview');
  const bar = owner.createElement('div');
  let scale = 1,
    x = 0,
    y = 0;
  function repaint() {
    copy.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
  }
  function fit() {
    x = y = 0;
    scale = Math.min(
      1,
      (dialog.clientWidth - 36) / image.naturalWidth,
      (dialog.clientHeight - 64) / image.naturalHeight,
    );
    repaint();
  }
  for (const name of ['适应窗口', '原尺寸', '关闭']) {
    const b = owner.createElement('button');
    b.className = 'button';
    b.innerText = uiLabel(name);
    b.onclick =
      name === '关闭'
        ? () => dialog.close()
        : name === '原尺寸'
          ? () => {
              x = y = 0;
              scale = 1;
              repaint();
            }
          : fit;
    bar.append(b);
  }
  copy.removeAttribute('style');
  copy.draggable = false;
  copy.onpointerdown = (e) => {
    e.preventDefault();
    copy.setPointerCapture(e.pointerId);
  };
  copy.onpointermove = (e) => {
    if (copy.hasPointerCapture(e.pointerId)) {
      x += e.movementX;
      y += e.movementY;
      repaint();
    }
  };
  dialog.onwheel = (e) => {
    e.preventDefault();
    scale = Math.min(8, Math.max(0.03, scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    repaint();
  };
  dialog.append(copy, bar);
  dialog.onclose = () => dialog.remove();
  owner.body.append(dialog);
  dialog.showModal();
  fit();
}
export async function compressChoice(file: File, owner: Document) {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) return file;
  const bitmap = await createImageBitmap(file),
    c = owner.createElement('canvas');
  const scale = Math.min(1, 1920 / bitmap.width, 1920 / bitmap.height);
  c.width = Math.max(1, Math.round(bitmap.width * scale));
  c.height = Math.max(1, Math.round(bitmap.height * scale));
  c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height);
  const before = bitmap.width + ' × ' + bitmap.height;
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/webp', 0.86));
  if (!blob || blob.type !== 'image/webp') return file;
  const after = new File([blob], file.name.replace(/\.[^.]+$/, '') + '-压缩.webp', { type: blob.type });
  return new Promise<File | null>((resolve) => {
    const d = owner.createElement('dialog');
    d.className = 'dt-compress';
    const title = owner.createElement('h3');
    title.textContent = tr('files.chooseAPastedImage');
    d.append(title);
    for (const [text, value] of [
      [tr('files.originalImage') + ' ' + before, file],
      [tr('files.compress') + ' ' + c.width + ' × ' + c.height, after],
      [tr('common.cancel'), null],
    ] as const) {
      const b = owner.createElement('button');
      b.className = 'button';
      b.textContent = text + (value ? ' · ' + Math.ceil(value.size / 1024) + ' KiB' : '');
      b.onclick = () => {
        resolve(value);
        d.close();
      };
      d.append(b);
    }
    const img = owner.createElement('img');
    img.src = c.toDataURL('image/webp', 0.86);
    img.onclick = () => inspectImage(img);
    d.append(img);
    d.onclose = () => {
      resolve(null);
      d.remove();
    };
    owner.body.append(d);
    d.showModal();
  });
}
