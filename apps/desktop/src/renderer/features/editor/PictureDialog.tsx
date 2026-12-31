import { useEffect, useRef, useState } from 'react';
import { tr } from '../../../i18n/index.ts';
import { applyPicture, type PictureEdit } from './live-picture.ts';
import { ImageShare, PlacementOptions } from './LayoutSettings.tsx';
import { pictureTag, readPicture, type LayoutOptions, type Placement } from './picture-format.ts';

export function PictureDialog({
  edit,
  options,
  close,
}: {
  edit: PictureEdit;
  options: LayoutOptions;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { picture } = readPicture(edit.tag);
  const [mode, setMode] = useState<Placement | ''>(edit.inheritedPair ? '' : (picture.placement ?? ''));
  const [unit, setUnit] = useState(picture.width ? (picture.percent ? '%' : 'px') : 'auto');
  const [width, setWidth] = useState(String(picture.width ?? ''));
  const [share, setShare] = useState(picture.share ?? options.imageShare);
  const [caption, setCaption] = useState(picture.caption ?? edit.title ?? '');
  const [stale, warn] = useState(false);
  const effective = mode || options.imagePlacement;
  const pair = effective === 'image-left' || effective === 'image-right';
  const canPair = edit.canPair && options.imageColumns;
  const hint = !options.imageColumns
    ? tr('editor.mixOff')
    : edit.canPair
      ? tr('editor.nearbyCaption')
      : tr('editor.noTextPair');
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  function commit(value: string) {
    if (applyPicture(edit, value)) close();
    else warn(true);
  }
  return (
    <dialog
      ref={dialog}
      className="dt-layout-dialog dt-layout-photo"
      aria-label={tr('editor.editPicture')}
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const label = caption.trim();
          commit(
            pictureTag({
              placement: mode || undefined,
              width: unit !== 'auto' && effective !== 'full' ? Number(width) : undefined,
              percent: unit === '%',
              share:
                (pair || effective === 'auto') && (share !== options.imageShare || picture.share)
                  ? share
                  : undefined,
              caption: label === (edit.title ?? '') ? undefined : label,
            }),
          );
        }}
      >
        <h2>{tr('editor.editPicture')}</h2>
        <label>
          {tr('editor.layoutField')}
          <select
            value={mode}
            data-picture-placement
            onChange={(e) => setMode(e.target.value as Placement | '')}
          >
            <option value="">{tr('editor.inheritLayout')}</option>
            <PlacementOptions canPair={canPair} />
          </select>
        </label>
        <p>{hint}</p>
        {canPair && (pair || effective === 'auto') && <ImageShare share={share} change={setShare} />}
        {effective !== 'full' && (
          <label>
            {tr('editor.width')}
            <span className="dt-width-controls">
              {unit !== 'auto' && (
                <input
                  type="number"
                  min={unit === '%' ? 1 : 16}
                  max={unit === '%' ? 100 : 8192}
                  aria-label={tr('editor.width')}
                  value={width}
                  required
                  onChange={(e) => setWidth(e.target.value)}
                />
              )}
              <select
                aria-label={tr('editor.sizeUnit')}
                value={unit}
                onChange={(e) => {
                  const value = e.target.value;
                  setUnit(value);
                  setWidth(
                    value === '%'
                      ? '100'
                      : String(picture.width && !picture.percent ? picture.width : options.imageMax),
                  );
                }}
              >
                <option value="auto">{tr('editor.autoWidth')}</option>
                <option value="px">{tr('editor.pixelWidth')}</option>
                <option value="%">{tr('editor.percentWidth')} (%)</option>
              </select>
            </span>
          </label>
        )}
        <label className="dt-caption-input">
          {tr('editor.captionLabel')}
          <input value={caption} maxLength={240} onChange={(e) => setCaption(e.target.value)} />
        </label>
        <p>{tr('editor.layoutWrite')}</p>
        {stale && <p role="alert">{tr('editor.outdatedLayout')}</p>}
        <div className="dt-layout-actions">
          {edit.tag && (
            <button type="button" className="button" disabled={stale} onClick={() => commit('')}>
              {tr('editor.clearImageStyle')}
            </button>
          )}
          <button type="button" className="button" onClick={close}>
            {tr('common.cancel')}
          </button>
          <button type="submit" className="button primary" disabled={stale}>
            {tr('editor.saveImageStyle')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
