import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';

const publicRoot = path.resolve(import.meta.dirname, '../public');
const distRoot = path.resolve(import.meta.dirname, '../dist');
const entries = await readdir(publicRoot, {recursive: true, withFileTypes: true});
let verified = 0;
for (const entry of entries.filter((entry) => entry.isFile())) {
  const source = path.join(entry.parentPath, entry.name);
  const relative = path.relative(publicRoot, source);
  const [expected, actual] = await Promise.all([
    readFile(source),
    readFile(path.join(distRoot, relative)),
  ]);
  assert.ok(actual.equals(expected), `dist/${relative} differs from public/${relative}`);
  verified++;
}
assert.ok(verified > 0, 'No public assets verified');
console.log(`Verified ${verified} public assets byte-for-byte in dist/.`);
