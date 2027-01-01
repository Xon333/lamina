import {useEffect, useMemo, useRef} from 'react';
import SceneRenderer from './scene-renderer';
import {projectGeometry, requestedGeometry} from './scene-scope';
import type {Atlas} from './anatomy';
import type {SceneState} from './scene-state';
interface Props {
  atlas: Atlas;
  state: SceneState;
  onSelect: (id: string) => void;
  onProgress: (n: number) => void;
  onError: (s: string) => void;
}
export default function AnatomyScene({atlas, state, ...callbacks}: Props) {
  const requested = requestedGeometry(state),
    key = JSON.stringify(requested ?? null);
  const projected = useMemo(() => projectGeometry(atlas, requested), [atlas, key]);
  const progress = useRef(callbacks.onProgress);
  progress.current = callbacks.onProgress;
  useEffect(() => {
    progress.current(projected.parts.length ? 0 : 100);
  }, [projected]);
  if (!projected.parts.length) return <div className="scene" data-geometry-parts="0" />;
  return <SceneRenderer {...callbacks} geometry={projected} state={state} />;
}
