import type {Atlas, Part} from './anatomy';
import type {SceneState} from './scene-state';

export interface SceneGeometry {
  parts: readonly Part[];
  chunks: readonly {
    source: Atlas['chunks'][number];
    partIndices: readonly number[];
  }[];
}

export function requestedGeometry(state: SceneState): string[] | undefined {
  const scope = state.scope ?? (state.context?.length ? state.context : undefined);
  if (scope === undefined) return undefined;
  return [...new Set([...scope, ...(state.context ?? []), ...state.selected])].sort();
}

export function projectGeometry(atlas: Atlas, requested: string[] | undefined): SceneGeometry {
  const ids = requested === undefined ? null : new Set(requested);
  const visibleParts = ids ? atlas.parts.filter((part) => ids.has(part.id)) : atlas.parts;
  const wholeAtlas = visibleParts.length === atlas.parts.length;
  const parts = wholeAtlas ? atlas.parts : visibleParts;
  const byChunk = new Map<number, number[]>();
  parts.forEach((part, index) => {
    const indices = byChunk.get(part.chunk);
    if (indices) indices.push(index);
    else byChunk.set(part.chunk, [index]);
  });
  const chunkIndices = wholeAtlas ? atlas.chunks.keys() : [...byChunk.keys()].sort((a, b) => a - b);
  const chunks = Array.from(chunkIndices, (index) => ({
    source: atlas.chunks[index],
    partIndices: byChunk.get(index) ?? [],
  }));
  return {parts, chunks};
}
