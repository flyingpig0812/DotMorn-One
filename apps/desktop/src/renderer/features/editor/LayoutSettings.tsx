import { tr } from '../../../i18n/index.ts';
import { placements, type LayoutOptions, type Placement } from './picture-format.ts';
import './picture-layout.css';

const modes = {
  auto: 'editor.layoutAuto',
  left: 'editor.layoutLeft',
  center: 'editor.layoutCenter',
  right: 'editor.layoutRight',
  full: 'editor.layoutFull',
  'image-left': 'editor.imageLeft',
  'image-right': 'editor.imageRight',
} as const;
export function PlacementOptions({ canPair = true }: { canPair?: boolean }) {
  return placements.map((mode: Placement) => (
    <option key={mode} disabled={!canPair && mode.startsWith('image-')} value={mode}>
      {tr(modes[mode])}
    </option>
  ));
}
export function ImageShare({ share, change }: { share: number; change: (value: number) => void }) {
  return (
    <label>
      {tr('editor.imageShare')}
      <span className="dt-share">
        <input
          type="range"
          min="25"
          max="60"
          step="1"
          value={share}
          aria-label={tr('editor.imageShare')}
          onChange={(e) => change(e.target.valueAsNumber)}
        />
        <output>{share}%</output>
      </span>
    </label>
  );
}

export function LayoutSettings({
  options: o,
  change,
}: {
  options: LayoutOptions;
  change: (value: Partial<LayoutOptions>) => void;
}) {
  function toggle(
    key: 'smartImages' | 'imageColumns' | 'stackImages' | 'showCaptions' | 'listLevels' | 'compatibleLists',
    label: string,
  ) {
    return (
      <label>
        {label}
        <input
          type="checkbox"
          role="switch"
          checked={o[key]}
          onChange={(e) => change({ [key]: e.target.checked })}
        />
      </label>
    );
  }
  return (
    <fieldset className="dt-layout-options">
      <legend>{tr('editor.layoutSection')}</legend>
      <p>{tr('editor.layoutSafety')}</p>
      {toggle('smartImages', tr('editor.fitImages'))}
      {o.smartImages && (
        <>
          <label>
            {tr('editor.maxImageSize')}
            <input
              type="number"
              min={160}
              max={4096}
              key={o.imageMax}
              defaultValue={o.imageMax}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                const field = e.currentTarget;
                if (field.value && field.validity.valid) change({ imageMax: field.valueAsNumber });
                else field.value = String(o.imageMax);
              }}
            />
          </label>
          <p>{tr('editor.maxImageHint')}</p>
        </>
      )}
      <label>
        {tr('editor.placeImages')}
        <select
          value={o.imagePlacement}
          onChange={(e) => change({ imagePlacement: e.target.value as Placement })}
        >
          <PlacementOptions canPair={o.imageColumns} />
        </select>
      </label>
      {toggle('imageColumns', tr('editor.mixImages'))}
      {o.imageColumns && (
        <>
          <ImageShare share={o.imageShare} change={(imageShare) => change({ imageShare })} />
          {toggle('stackImages', tr('editor.narrowStack'))}
        </>
      )}
      {toggle('showCaptions', tr('editor.captionsOn'))}
      {toggle('listLevels', tr('editor.listShape'))}
      <label>
        {tr('editor.spaceLabel')}
        <select
          value={o.paragraphSpacing}
          onChange={(e) => change({ paragraphSpacing: e.target.value as LayoutOptions['paragraphSpacing'] })}
        >
          <option value="compact">{tr('editor.spaceCompact')}</option>
          <option value="standard">{tr('editor.spaceStandard')}</option>
          <option value="relaxed">{tr('editor.spaceRelaxed')}</option>
        </select>
      </label>
      {toggle('compatibleLists', tr('editor.compatibleLists'))}
    </fieldset>
  );
}
