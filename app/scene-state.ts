import type {Part, SystemId} from './anatomy';
import type {View} from './camera-views';

export const HIGHLIGHTS = {azure: '#2ea3e6', magenta: '#bd4c61', lime: '#c18432'} as const;
export const DEFAULT_HIGHLIGHT = 'azure';
export const HIGHLIGHT_STORAGE_KEY = 'human-atlas.highlight';

export function readHighlight(value: unknown): keyof typeof HIGHLIGHTS {
  return value === 'magenta' || value === 'lime' ? value : DEFAULT_HIGHLIGHT;
}
export const HIGHLIGHT_LABELS = {
  azure: {en: 'Azure', sl: 'Azurna'},
  magenta: {en: 'Carmine', sl: 'Karminska'},
  lime: {en: 'Amber', sl: 'Jantarna'},
} as const;
export interface SceneState {
  highlight?: keyof typeof HIGHLIGHTS;
  labelConcepts?: ReadonlyMap<string, string>;
  scope?: string[];
  context?: string[];
  explode: number;
  visible: SystemId[];
  selected: string[];
  isolate: boolean;
  view: View;
  rotate: boolean;
  reset: number;
}
export const DEFAULT_VISIBLE: SystemId[] = [
  'cardiac',
  'sensory',
  'skeletal',
  'muscular',
  'arterial',
  'venous',
  'nervous',
  'respiratory',
  'digestive',
  'urinary',
  'lymphatic',
  'endocrine',
  'reproductive',
  'connective',
];

export function sceneVisibility(state: SceneState) {
  const hasContext = !!state.context?.length;
  const focusIds = hasContext
    ? state.context!
    : state.isolate
      ? state.selected
      : state.scope
        ? [...new Set([...state.scope, ...state.selected])]
        : null;
  const focus = focusIds === null ? null : new Set(focusIds);
  const highlighted = new Set(hasContext ? [] : state.selected);
  const systems = new Set(state.visible);
  const includes = (part: Pick<Part, 'id' | 'system'>) =>
    focus ? focus.has(part.id) : systems.has(part.system) || highlighted.has(part.id);
  return {hasContext, focusIds, highlighted, includes};
}
