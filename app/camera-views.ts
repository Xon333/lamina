import type {Atlas} from './anatomy';
import type {StudySide} from './study-region';

export const CAMERA_VIEWS = {
  'three-quarter': {direction: [0.35, 0.06, 1], en: 'Oblique', sl: 'Poševno'},
  front: {direction: [0, 0, 1], en: 'Anterior', sl: 'Od spredaj'},
  back: {direction: [0, 0, -1], en: 'Posterior', sl: 'Od zadaj'},
  'right-side': {direction: [-1, 0, 0], en: 'From right', sl: 'Z desne'},
  side: {direction: [1, 0, 0], en: 'From left', sl: 'Z leve'},
  superior: {direction: [0, 1, 0.0001], en: 'Superior', sl: 'Od zgoraj'},
  inferior: {direction: [0, -1, 0.0001], en: 'Inferior', sl: 'Od spodaj'},
} as const;
export type View = keyof typeof CAMERA_VIEWS;

function surfaceRegion(
  atlas: Atlas | null,
  scope: string[] | undefined,
): 'hand' | 'foot' | undefined {
  const within = (id: string) => {
    const members = new Set(atlas?.regions?.find((region) => region.id === id)?.elements);
    return !!scope?.length && scope.every((id) => members.has(id));
  };
  return within('hand') ? 'hand' : within('foot') ? 'foot' : undefined;
}

export function defaultStudyView(atlas: Atlas, scope: string[] | undefined): View {
  return surfaceRegion(atlas, scope) === 'foot' ? 'superior' : 'front';
}

export function cameraViewOptions(
  atlas: Atlas | null,
  scope: string[] | undefined,
  side?: StudySide,
) {
  const surface = surfaceRegion(atlas, scope),
    hand = surface === 'hand',
    foot = surface === 'foot';
  return (Object.keys(CAMERA_VIEWS) as View[]).map((id) => {
    let {en, sl}: {en: string; sl: string} = CAMERA_VIEWS[id];
    if (side && side !== 'both' && (id === 'side' || id === 'right-side')) {
      const lateral = (id === 'right-side') === (side === 'right');
      en = lateral ? 'Lateral' : 'Medial';
      sl = lateral ? 'Lateralni pogled' : 'Medialni pogled';
    }
    if (hand && id === 'front') {
      en = 'Palmar · anterior';
      sl = 'Od spredaj · palmarno';
    }
    if (hand && id === 'back') {
      en = 'Dorsal · posterior';
      sl = 'Od zadaj · dorzalno';
    }
    if (foot && id === 'superior') {
      en = 'Dorsal · superior';
      sl = 'Od zgoraj · dorzalno';
    }
    if (foot && id === 'inferior') {
      en = 'Plantar · inferior';
      sl = 'Od spodaj · plantarno';
    }
    return {id, en, sl};
  });
}
