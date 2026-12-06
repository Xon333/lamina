import assert from 'node:assert/strict';
import {test} from 'vitest';
import {readFileSync} from 'node:fs';
import {projectGeometry, requestedGeometry} from '../app/scene-scope.ts';
import {sceneVisibility} from '../app/scene-state.ts';
const base = {
  selected: [],
  visible: ['skeletal'],
  view: 'front',
  reset: 1,
  rotate: false,
  isolate: false,
  explode: 0,
};
const part = (id, chunk) => ({
  id,
  chunk,
  positions: 0,
  normals: 36,
  indices: 56,
  vertexCount: 3,
  indexCount: 3,
  bounds: [
    [0, 0, 0],
    [1, 1, 1],
  ],
  name: id,
  conceptId: id,
  system: 'skeletal',
});
const atlas = {
  version: 'fixture',
  parts: [part('a', 2), part('b', 0), part('c', 2)],
  concepts: [{id: 'whole', name: 'whole', elements: ['a', 'b', 'c']}],
  chunks: [
    {url: '/0', bytes: 100},
    {url: '/1', bytes: 100},
    {url: '/2', bytes: 100},
  ],
  triangles: 3,
};
test('Explorer retains the exact original catalogue including hidden selectable systems', () => {
  assert.equal(requestedGeometry({...base, selected: ['a']}), undefined);
  const plan = projectGeometry(atlas, undefined);
  assert.equal(plan.parts, atlas.parts);
  assert.deepEqual(
    plan.chunks.map(({source}) => source),
    atlas.chunks,
  );
  assert.deepEqual(
    plan.chunks.map(({partIndices}) => partIndices),
    [[1], [], [0, 2]],
  );
});
test('region includes context and an explicit out-of-layer selection; keys ignore ordering and duplicates', () => {
  const a = requestedGeometry({...base, scope: ['c', 'a'], context: ['b'], selected: ['a']});
  assert.deepEqual(a, ['a', 'b', 'c']);
  assert.deepEqual(
    a,
    requestedGeometry({...base, scope: ['a', 'c', 'a'], context: ['b'], selected: ['a']}),
  );
  assert.deepEqual(requestedGeometry({...base, context: ['c']}), ['c']);
});
test('ordinary selection and isolation within a region keep the same geometry key', () => {
  const scope = ['a', 'c'];
  assert.deepEqual(
    requestedGeometry({...base, scope}),
    requestedGeometry({...base, scope, selected: ['c'], isolate: true}),
  );
});
test('empty and unknown scopes never fall back to the entire atlas', () => {
  assert.equal(projectGeometry(atlas, []).parts.length, 0);
  assert.equal(projectGeometry(atlas, ['unknown']).chunks.length, 0);
});
test('regional projections retain every original part, descriptor and catalogue order', () => {
  const real = JSON.parse(readFileSync(new URL('../public/models/atlas.json', import.meta.url)));
  const before = JSON.stringify(real);
  for (const parity of [0, 1]) {
    const originals = real.parts.filter((_, i) => i % 2 === parity);
    const requested = originals.map((part) => part.id).reverse();
    const out = projectGeometry(real, requested);
    assert.equal(out.parts.length, originals.length);
    for (const [index, original] of originals.entries()) assert.equal(out.parts[index], original);
    const expected = real.chunks.flatMap((source, chunk) => {
      const indices = originals.flatMap((part, i) => (part.chunk === chunk ? [i] : []));
      return indices.length ? [{source, indices}] : [];
    });
    assert.equal(out.chunks.length, expected.length);
    for (const [i, {source, indices}] of expected.entries()) {
      assert.equal(out.chunks[i].source, source);
      assert.deepEqual(out.chunks[i].partIndices, indices);
    }
  }
  assert.equal(
    projectGeometry(
      real,
      real.parts.map((p) => p.id),
    ).parts,
    real.parts,
  );
  assert.equal(JSON.stringify(real), before);
});

test('visibility and highlighting agree across Explorer, region, isolate, and neutral context', () => {
  const parts = [
    {id: 'a', system: 'skeletal'},
    {id: 'b', system: 'muscular'},
    {id: 'c', system: 'muscular'},
  ];
  for (const {patch, visible, highlights} of [
    {patch: {selected: ['b']}, visible: ['a', 'b'], highlights: ['b']},
    {patch: {scope: ['a'], selected: ['b']}, visible: ['a', 'b'], highlights: ['b']},
    {patch: {scope: ['a'], selected: ['b'], isolate: true}, visible: ['b'], highlights: ['b']},
    {
      patch: {scope: ['a'], selected: ['b'], context: ['c'], isolate: true},
      visible: ['c'],
      highlights: [],
    },
    {patch: {scope: [], selected: []}, visible: [], highlights: []},
  ]) {
    const policy = sceneVisibility({...base, ...patch});
    assert.deepEqual(
      parts.filter(policy.includes).map(({id}) => id),
      visible,
    );
    assert.deepEqual([...policy.highlighted], highlights);
  }
});
