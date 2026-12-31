import { isolateHistory } from '@codemirror/commands';
import type { Text } from '@codemirror/state';
import { WidgetType, type EditorView } from '@codemirror/view';
import { pictureMeasured } from './layout-field.ts';
import { tr, uiLabel } from '../../../i18n/index.ts';
import { displayLocale } from '../../../i18n/format.ts';
import { inspectImage } from '../attachments/image-tools.ts';
import { pictureStyle, pictureTag, readPicture, wideImage, type LayoutOptions } from './picture-format.ts';

export type ImageLoader = (href: string) => Promise<string | null>;
export type PictureEdit = {
  view: EditorView;
  source: Text;
  end: number;
  tag: string;
  title?: string;
  canPair: boolean;
  inheritedPair: boolean;
};
export function applyPicture(edit: PictureEdit, tag: string) {
  const { view, source, end, tag: old } = edit;
  if (
    view.state.doc !== source ||
    view.state.readOnly ||
    view.composing ||
    view.contentDOM.dataset.composing ||
    !view.dom.isConnected ||
    view.state.sliceDoc(end, end + old.length) !== old
  )
    return false;
  if (tag !== old)
    view.dispatch({
      changes: { from: end, to: end + old.length, insert: tag },
      annotations: isolateHistory.of('full'),
      userEvent: 'input.picture',
    });
  return true;
}

// The picture stays on its own source line. In a pair it is positioned beside the text,
// with only the extra height reserved on that line so CM's selection and gutters stay valid.
function observePicture(view: EditorView, box: HTMLElement, card: HTMLElement) {
  const observer = new ResizeObserver(() => {
    // A CM line decoration can replace the captured handle halfway through a drag.
    // Keep the placeholder stable until release, then measure the committed widget.
    if (!box.isConnected || box.hasAttribute('data-resizing')) return;
    const line = box.closest<HTMLElement>('.cm-line');
    if (!line) return;
    const pair = box.closest<HTMLElement>('.dt-live-pair');
    const bounds = card.getBoundingClientRect();
    const size = Math.round(bounds.width) + 'x' + Math.round(bounds.height);
    let reserve = 'auto';
    if (pair && getComputedStyle(card).position === 'absolute') {
      const gap = box.getBoundingClientRect().top - pair.getBoundingClientRect().top;
      reserve = Math.max(0, Math.ceil(bounds.height - gap)) + 'px';
    }
    // A restored tab can replace a one-line placeholder with a cached image of
    // the same size. Measure natural content height, then restore the full-height
    // editing surface before paint so a click below the last line still works.
    box.dataset.measuring = '';
    view.requestMeasure({
      key: box,
      read: () => box,
      write: (target) => target.removeAttribute('data-measuring'),
    });
    if (line.dataset.imageSize === size && line.style.getPropertyValue('--image-reserve') === reserve) return;
    const at = view.state.doc.lineAt(view.posAtDOM(box)).from;
    view.dispatch({ effects: pictureMeasured.of({ at, reserve, size }) });
  });
  const pair = box.closest('.dt-live-pair');
  if (pair) observer.observe(pair);
  observer.observe(card);
  return observer;
}

const observers = new WeakMap<HTMLElement, ResizeObserver>();
export class ImageWidget extends WidgetType {
  private readonly locale = displayLocale();
  constructor(
    readonly target: string,
    readonly alt: string,
    readonly load: ImageLoader,
    readonly end: number,
    readonly tag: string,
    readonly title: string | undefined,
    readonly options: LayoutOptions,
    readonly canPair: boolean,
    readonly open: (edit: PictureEdit) => void,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return (
      this.locale === other.locale &&
      this.target === other.target &&
      this.alt === other.alt &&
      this.tag === other.tag &&
      this.end === other.end &&
      this.title === other.title &&
      this.canPair === other.canPair &&
      this.options === other.options
    );
  }
  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const container = doc.createElement('span');
    container.className = 'cm-live-image';
    container.textContent = this.alt || uiLabel('图片');
    void this.load(this.target)
      .then((source) => {
        if (!source || !container.isConnected) return;
        const card = doc.createElement('span');
        card.className = 'dt-picture-slot';
        const figure = doc.createElement('span');
        figure.className = 'dt-picture';
        const image = doc.createElement('img');
        image.alt = this.alt;
        if (this.title) image.title = this.title;
        const { picture } = readPicture(this.tag);
        const inheritedPair =
          this.tag.trim() === '<!-- mynode-width=0 align=right -->' && !!container.closest('.dt-live-pair');
        if (inheritedPair) picture.placement = undefined;
        const size = (wide: boolean) => {
          Object.assign(figure.style, pictureStyle(picture, this.options, wide));
          image.style.width =
            picture.width || (picture.placement ?? this.options.imagePlacement) === 'full' ? '100%' : '';
        };
        size(false);
        image.onload = () => {
          if (!container.isConnected) return;
          const wide = wideImage(image.naturalWidth, image.naturalHeight);
          if (wide) container.dataset.panorama = 'true';
          size(wide);
          view.requestMeasure();
        };
        image.onclick = () => inspectImage(image);
        figure.append(image);
        const caption = picture.caption ?? this.title;
        if (this.options.showCaptions && caption) {
          const label = doc.createElement('span');
          label.className = 'dt-picture-caption';
          label.textContent = caption;
          figure.append(label);
        }
        function control(className: string, label: string, symbol: string) {
          const button = doc.createElement('button');
          button.type = 'button';
          button.className = className;
          button.title = button.ariaLabel = label;
          button.textContent = symbol;
          figure.append(button);
          return button;
        }
        const snapshot = (): PictureEdit => ({
          view,
          source: view.state.doc,
          tag: this.tag,
          end: this.end,
          title: this.title,
          canPair: this.canPair,
          inheritedPair,
        });
        const layout = control('dt-picture-edit', tr('editor.editPicture'), '⋯');
        layout.onclick = () => {
          if (container.isConnected && !view.state.readOnly && !view.composing) this.open(snapshot());
        };
        const drag = control('image-grip', tr('editor.dragToAdjustImageWidth'), '↘');
        drag.tabIndex = -1;
        container.onmousedown = (event) => {
          event.preventDefault();
          event.stopPropagation();
        };
        drag.onpointerdown = (event) => {
          if (view.state.readOnly || event.button !== 0) return;
          event.preventDefault();
          const edit = snapshot(),
            start = event.clientX,
            width = image.clientWidth;
          const max = Math.max(48, card.clientWidth);
          drag.setPointerCapture(event.pointerId);
          container.dataset.resizing = '';
          let moved = false;
          drag.onpointermove = (move) => {
            if (Math.abs(move.clientX - start) < 2 && !moved) return;
            moved = true;
            figure.style.maxWidth = '100%';
            image.style.width = '100%';
            figure.style.width = Math.round(Math.min(max, Math.max(48, width + move.clientX - start))) + 'px';
          };
          const done = (save: boolean) => {
            drag.onpointermove = drag.onpointercancel = drag.onpointerup = drag.onlostpointercapture = null;
            delete container.dataset.resizing;
            if (
              !save ||
              !moved ||
              !applyPicture(edit, pictureTag({ ...picture, width: image.clientWidth, percent: false }))
            ) {
              size(!!container.dataset.panorama);
            }
            view.requestMeasure();
          };
          drag.onpointerup = () => done(true);
          drag.onpointercancel = drag.onlostpointercapture = () => done(false);
        };
        card.append(figure);
        container.replaceChildren(card);
        observers.set(container, observePicture(view, container, card));
        image.src = source;
      })
      .catch(() => {});
    return container;
  }
  destroy(dom: HTMLElement) {
    observers.get(dom)?.disconnect();
  }
}
