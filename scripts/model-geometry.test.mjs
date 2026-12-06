import {test} from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import {mergePickerGeometries} from '../app/model-geometry.ts';

function picker(z, id, extraFace = false) {
  const geometry = new T.BufferGeometry();
  const positions = [-0.5, -0.5, z, 0.5, -0.5, z, 0, 0.5, z];
  if (extraFace) positions.push(2, -0.5, z, 3, -0.5, z, 2.5, 0.5, z);
  const count = positions.length / 3;
  const normals = new Int16Array(positions.length);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 32767;
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new T.BufferAttribute(normals, 3, true));
  geometry.setAttribute('partIndex', new T.BufferAttribute(new Float32Array(count).fill(id), 1));
  geometry.setIndex(
    new T.BufferAttribute(
      Uint32Array.from({length: count}, (_, i) => i),
      1,
    ),
  );
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

test('shared picker arrays preserve bounded raycasts at nonzero index offsets and exploded translations', () => {
  // Overlapping XY bounds make an incorrect full-batch drawRange hit another part.
  const pickers = [picker(0, 4), picker(0.3, 8, true), picker(0.6, 12)];
  const sourceBuffers = new Set(
    pickers.flatMap((geometry) =>
      [...Object.values(geometry.attributes), geometry.index].map(({array}) => array.buffer),
    ),
  );
  const originals = pickers.map((geometry) => geometry.clone());
  const boxes = pickers.map((geometry) => geometry.boundingBox),
    spheres = pickers.map((geometry) => geometry.boundingSphere);
  const merged = mergePickerGeometries(pickers),
    material = new T.MeshBasicMaterial();
  assert.ok(merged.attributes.normal.array instanceof Int16Array);
  assert.equal(merged.attributes.normal.normalized, true);
  for (const {array} of [...Object.values(merged.attributes), merged.index])
    assert.ok(!sourceBuffers.has(array.buffer), 'The renderer owns its merged buffers');
  let hits = 0,
    start = 0;
  for (let i = 0; i < pickers.length; i++) {
    const geometry = pickers[i];
    const original = originals[i];
    const end = start + original.index.count;
    assert.equal(geometry.boundingBox, boxes[i]);
    assert.equal(geometry.boundingSphere, spheres[i]);
    assert.equal(geometry.attributes.position, merged.attributes.position);
    assert.equal(geometry.attributes.normal, merged.attributes.normal);
    assert.equal(geometry.index, merged.index);
    assert.equal(geometry.attributes.partIndex, undefined);
    assert.deepEqual(geometry.drawRange, {start, count: original.index.count});
    for (const name of ['position', 'normal'])
      assert.deepEqual(
        merged.attributes[name].array.subarray(start * 3, end * 3),
        original.attributes[name].array,
      );
    assert.deepEqual(
      Array.from(merged.index.array.subarray(start, end)),
      Array.from(original.index.array, (index) => index + start),
    );
    assert.deepEqual(
      merged.attributes.partIndex.array.subarray(start, end),
      original.attributes.partIndex.array,
    );
    for (const translation of [new T.Vector3(), new T.Vector3(i * 0.7, 0.2, -0.4)]) {
      const before = new T.Mesh(original, material),
        after = new T.Mesh(geometry, material);
      before.position.copy(translation);
      after.position.copy(translation);
      before.updateMatrixWorld(true);
      after.updateMatrixWorld(true);
      for (const origin of [
        new T.Vector3(0, 0, 3),
        new T.Vector3(0.2, 0.1, 3),
        new T.Vector3(0, 0, -3),
      ]) {
        const target = new T.Vector3(0, 0, i * 0.3).add(translation);
        const worldOrigin = origin.clone().add(translation),
          raycaster = new T.Raycaster(worldOrigin, target.clone().sub(worldOrigin).normalize());
        const expected = raycaster.intersectObject(before, false),
          actual = raycaster.intersectObject(after, false);
        assert.equal(
          actual.length,
          expected.length,
          `part ${i}, translation ${translation.toArray().join(',')}, origin ${origin.toArray().join(',')}`,
        );
        for (let j = 0; j < expected.length; j++) {
          hits++;
          assert.ok(Math.abs(actual[j].distance - expected[j].distance) < 1e-10);
          assert.ok(actual[j].point.distanceTo(expected[j].point) < 1e-10);
          assert.ok(actual[j].normal.distanceTo(expected[j].normal) < 1e-10);
        }
      }
    }
    start = end;
  }
  assert.equal(hits, 12, 'Front-side picking stays enabled and back-side picking stays disabled.');
  for (const geometry of [...originals, ...pickers, merged]) geometry.dispose();
  material.dispose();
});
