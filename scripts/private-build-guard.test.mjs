import {test} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, rm, symlink} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {parseConfigFileTextToJson} from 'typescript';
import {
  checkPublicInputs,
  checkBundleOutput,
  privateJson,
  approvedPublicFile,
} from './private-build-guard.mjs';
import {createCourseFixture} from './course-fixture.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'atlas-build-test-'));
  for (const dir of ['public/models', 'app', 'scripts', '.private-course'])
    await mkdir(path.join(root, dir), {recursive: true});
  await writeFile(
    path.join(root, 'public/models/atlas.json'),
    '{"version":"Synthetic public catalogue"}',
  );
  await writeFile(path.join(root, 'public/models/body-0.bin'), 'synthetic public mesh');
  await writeFile(path.join(root, 'app/page.tsx'), 'export default ()=>null;');
  t.onTestFinished(() => rm(root, {recursive: true, force: true}));
  return root;
}
test('only reviewed regional geometry filenames enter the public build', () => {
  assert.equal(approvedPublicFile('models/region-hand-right-0123456789abcdef.bin.gz'), true);
  for (const file of [
    'models/region-course-right-0123456789abcdef.bin',
    'models/region-hand-right-course.pdf',
    'models/region-hand-right-0123456789abcdef.json',
    'models/region-hand-right-current.bin',
    'models/region-hand-right-0123456789abcdef.bin.gz/../course.json',
  ])
    assert.equal(approvedPublicFile(file), false);
});
test('private staging and synthetic server tests remain outside public build inputs', async (t) => {
  const root = await fixture(t);
  const snapshot = JSON.stringify(createCourseFixture().course);
  await writeFile(path.join(root, '.private-course/human-atlas-course.json'), snapshot);
  await writeFile(path.join(root, 'scripts/synthetic-fixture.json'), snapshot);
  await checkPublicInputs(root, {VITE_PUBLIC_FEATURE: 'example'});
  assert.equal(privateJson(snapshot), true);
  assert.equal(privateJson('{"a":{"privateCourseMaterial":true}}'), true);
  assert.equal(privateJson('code mentioning privateCourseMaterial'), false);
});
test('copied or renamed private JSON and lecture assets cannot enter public', async (t) => {
  const root = await fixture(t);
  for (const [name, contents] of [
    ['.assetsignore', '_worker.js\n'],
    ['course.json', JSON.stringify(createCourseFixture().course)],
    ['renamed.json', '{}'],
    ['source.pdf', '%PDF'],
    ['renamed.png', 'image bytes'],
  ]) {
    const target = path.join(root, 'public', name);
    await writeFile(target, contents);
    await assert.rejects(checkPublicInputs(root), /privacy guard/);
    await rm(target);
  }
  await writeFile(
    path.join(root, 'public/models/atlas.json'),
    JSON.stringify(createCourseFixture().course),
  );
  await assert.rejects(checkPublicInputs(root), /private course overlay detected/);
});
test('private client imports/assets and symlinked assets are rejected', async (t) => {
  const root = await fixture(t);
  for (const name of ['lecture.png', 'renamed.json', 'course.json', '.assetsignore']) {
    const target = path.join(root, 'app', name);
    await writeFile(target, 'synthetic');
    await assert.rejects(checkPublicInputs(root), /privacy guard/);
    await rm(target);
  }
  await symlink(path.join(root, '.private-course'), path.join(root, 'app', 'private-link'));
  await assert.rejects(checkPublicInputs(root), /symlinks/);
});
test('private VITE values fail while runtime ATLAS values are never read by build guard', async (t) => {
  const root = await fixture(t);
  await assert.rejects(
    checkPublicInputs(root, {VITE_COURSE_FILE: '/private/course.json'}),
    /runtime ATLAS/,
  );
  await assert.rejects(
    checkPublicInputs(root, {VITE_OTHER: JSON.stringify(createCourseFixture().course)}),
    /runtime ATLAS/,
  );
  const previous = process.env.ATLAS_COURSE_FILE;
  process.env.ATLAS_COURSE_FILE = '/this-private-input-does-not-exist.json';
  try {
    await checkPublicInputs(root);
  } finally {
    if (previous === undefined) delete process.env.ATLAS_COURSE_FILE;
    else process.env.ATLAS_COURSE_FILE = previous;
  }
});
test('finished build scan permits a root assets ignore file and rejects unreviewed output', async (t) => {
  const dist = await mkdtemp(path.join(os.tmpdir(), 'atlas-dist-test-'));
  t.onTestFinished(() => rm(dist, {recursive: true, force: true}));
  await mkdir(path.join(dist, 'assets'), {recursive: true});
  await writeFile(path.join(dist, 'index.html'), '<html>synthetic</html>');
  await writeFile(path.join(dist, 'assets', 'index-hash.js'), 'console.log("synthetic")');
  await writeFile(path.join(dist, '.assetsignore'), '_worker.js\n');
  await checkBundleOutput(dist);
  const nested = path.join(dist, 'assets', '.assetsignore');
  await writeFile(nested, '_worker.js\n');
  await assert.rejects(checkBundleOutput(dist), /dist\/assets\/\.assetsignore:/);
  await rm(nested);
  await writeFile(path.join(dist, 'assets', 'lecture-image.png'), 'private image');
  await assert.rejects(checkBundleOutput(dist), /privacy guard/);
});
test('Cloudflare cache rules cover only the HTML entry points and fingerprinted assets', async () => {
  const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.deepEqual(headers.trimEnd().split('\n\n'), [
    '/\n  Cache-Control: no-cache, no-store, must-revalidate',
    '/index.html\n  Cache-Control: no-cache, no-store, must-revalidate',
    '/assets/*\n  Cache-Control: public, max-age=31536000, immutable',
    '/models/region-*\n  Cache-Control: public, max-age=31536000, immutable',
  ]);
});
test('Wrangler builds serve the guarded dist directory with static previews', async () => {
  const file = 'wrangler.jsonc';
  const source = await readFile(new URL('../' + file, import.meta.url), 'utf8');
  const {config, error} = parseConfigFileTextToJson(file, source);
  assert.equal(error, undefined);
  assert.equal(config.assets.directory, './dist');
  assert.equal(config.main, undefined);
  assert.equal(config.assets.run_worker_first, undefined);
  assert.ok(
    config.previews && typeof config.previews === 'object' && !Array.isArray(config.previews),
  );
});
