import {useMemo} from 'react';
import {Layers3} from 'lucide-react';
import type {Atlas} from './anatomy';
import {
  STUDY_SIDES,
  STUDY_LAYERS,
  isStudyLayer,
  regionElements,
  type StudyFilters,
} from './study-region';

const SIDE_LABELS = {
  left: {sl: 'Leva stran', en: 'Left side'},
  right: {sl: 'Desna stran', en: 'Right side'},
};
const LAYER_LABELS = {
  bones: {sl: 'Kosti', en: 'Bones'},
  muscles: {sl: 'Kosti in mišice', en: 'Bones + muscles'},
  all: {sl: 'Vse plasti', en: 'All layers'},
};

export function RegionControls({
  atlas,
  elements,
  side = 'both',
  layer = 'bones',
  onChange,
  sl = false,
}: StudyFilters & {
  atlas: Atlas;
  elements: string[];
  sl?: boolean;
  onChange: (patch: StudyFilters) => void;
}) {
  const locale = sl ? 'sl' : 'en';
  const {sides, layers} = useMemo(() => {
    const choices = <T extends string>(values: readonly T[], members: (value: T) => string[]) => {
      const sets = values
        .map((value) => ({value, ids: members(value)}))
        .filter((option) => option.ids.length);
      return new Set(sets.map((option) => option.ids.join(','))).size > 1
        ? sets.map((option) => option.value)
        : [];
    };
    return {
      sides: choices(STUDY_SIDES, (value) => regionElements(atlas, elements, value, layer)),
      layers: choices(STUDY_LAYERS, (value) => regionElements(atlas, elements, side, value)),
    };
  }, [atlas, elements, side, layer]);
  if (!sides.length && !layers.length) return null;
  return (
    <div className="region-controls">
      {sides.length > 0 && (
        <div className="region-side" role="group" aria-label={sl ? 'Stran telesa' : 'Body side'}>
          {(['left', 'right'] as const).map((value) => {
            const next = side === 'both' ? (value === 'left' ? 'right' : 'left') : 'both';
            return (
              <button
                key={value}
                type="button"
                aria-label={SIDE_LABELS[value][locale]}
                aria-pressed={side === 'both' || side === value}
                disabled={side === value || !sides.includes(next)}
                onClick={() => onChange({side: next})}
              >
                {value === 'left' ? 'L' : 'R'}
              </button>
            );
          })}
        </div>
      )}
      {layers.length > 0 && (
        <label className="region-layer">
          <Layers3 size={15} aria-hidden="true" />
          <select
            aria-label={sl ? 'Plasti predela' : 'Region layers'}
            value={layer}
            onChange={(event) => {
              const value = event.target.value;
              if (isStudyLayer(value)) onChange({layer: value});
            }}
          >
            {layers.map((value) => (
              <option key={value} value={value}>
                {LAYER_LABELS[value][locale]}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
