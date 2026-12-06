import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {afterEach, test, vi} from 'vitest';
import {fetchCatalogue} from '../app/catalogue-client.ts';
import {fetchPrivateCourse, verifyCourseRuntime} from '../app/course-client.ts';
import {gitBlobSha} from '../server/git-blob.mjs';
import {createCourseFixture} from './course-fixture.mjs';

const links = {vaultName: 'Synthetic', vaultRoot: 'Notes', noteBaseUrl: null};

function runtimeFixture() {
  const fixture = createCourseFixture();
  const bytes = new TextEncoder().encode(fixture.rawCatalog).buffer;
  return {
    catalogue: {atlas: fixture.atlas, bytes},
    payload: {course: fixture.course, catalogBlobSha: fixture.catalogBlobSha, links},
  };
}

afterEach(() => vi.unstubAllGlobals());

test('the catalogue client retains the exact response bytes beside the parsed atlas', async () => {
  const {catalogue, payload} = runtimeFixture();
  // TextDecoder strips the BOM before parsing. Catalogue identity includes it.
  const bytes = new TextEncoder().encode('\uFEFF' + new TextDecoder().decode(catalogue.bytes));
  const fetcher = vi.fn().mockResolvedValue(new Response(bytes));
  vi.stubGlobal('fetch', fetcher);
  const {signal} = new AbortController();
  const loaded = await fetchCatalogue(signal);
  assert.deepEqual(loaded.atlas, catalogue.atlas);
  assert.deepEqual(new Uint8Array(loaded.bytes), bytes);
  assert.deepEqual(fetcher.mock.calls, [['/models/atlas.json', {signal, cache: 'no-store'}]]);
  const sha = gitBlobSha(bytes);
  assert.notEqual(sha, payload.catalogBlobSha);
  await assert.rejects(() => verifyCourseRuntime(payload, loaded), /catalogues do not match/);
  payload.catalogBlobSha = sha;
  payload.course.catalog.gitBlobSha = sha;
  assert.equal((await verifyCourseRuntime(payload, loaded)).catalogBlobSha, sha);
});

test('a missing or malformed catalogue never reaches the ready state', async () => {
  const {signal} = new AbortController();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, {status: 404}))
    .mockResolvedValueOnce(Response.json(null))
    .mockResolvedValueOnce(Response.json({version: 'missing geometry'}));
  vi.stubGlobal('fetch', fetcher);
  for (let attempt = 0; attempt < 3; attempt++) {
    await assert.rejects(() => fetchCatalogue(signal), /catalogue could not be loaded/);
  }
});

test('LAN HTTP still validates the response envelope and exact mesh membership', async () => {
  const {catalogue, payload} = runtimeFixture();
  vi.stubGlobal('crypto', undefined);
  const verified = await verifyCourseRuntime(payload, catalogue);
  assert.deepEqual(verified.links, links);
  await assert.rejects(
    () => verifyCourseRuntime({...payload, links: {vaultRoot: ''}}, catalogue),
    /Invalid source navigation/,
  );
  payload.course.selections[0].elements.reverse();
  await assert.rejects(() => verifyCourseRuntime(payload, catalogue), /ordered, deduplicated/);
});

test('a static page without the course marker makes no course request', async () => {
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /<meta\b[^>]*\bname=["']lamina-private-course["']/i);
  const {catalogue} = runtimeFixture();
  const fetcher = vi.fn();
  vi.stubGlobal('document', {querySelector: () => null});
  vi.stubGlobal('fetch', fetcher);

  assert.deepEqual(await fetchPrivateCourse(catalogue, new AbortController().signal), {
    status: 'unavailable',
  });
  assert.equal(fetcher.mock.calls.length, 0);
});

test('an opted-in page distinguishes missing, failed and verified course responses', async () => {
  const {catalogue, payload} = runtimeFixture();
  const {signal} = new AbortController();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, {status: 404}))
    .mockResolvedValueOnce(new Response('<title>Static app</title>'))
    .mockResolvedValueOnce(new Response(null, {status: 503}))
    .mockResolvedValueOnce(Response.json(payload));
  vi.stubGlobal('document', {
    querySelector: (selector) =>
      selector === 'meta[name="lamina-private-course"][content="enabled"]' ? {} : null,
  });
  vi.stubGlobal('fetch', fetcher);

  assert.deepEqual(await fetchPrivateCourse(catalogue, signal), {status: 'unavailable'});
  assert.deepEqual(await fetchPrivateCourse(catalogue, signal), {status: 'unavailable'});
  await assert.rejects(() => fetchPrivateCourse(catalogue, signal), /runtime unavailable/);
  const result = await fetchPrivateCourse(catalogue, signal);
  assert.equal(result.status, 'ready');
  assert.equal(result.runtime.catalogBlobSha, payload.catalogBlobSha);
  assert.deepEqual(fetcher.mock.lastCall, [
    '/api/course',
    {signal, cache: 'no-store', credentials: 'same-origin'},
  ]);
});

test('cancelled requests do not return a verified result after the response body arrives', async () => {
  const {catalogue, payload} = runtimeFixture();
  const abort = new AbortController();
  const body = Promise.withResolvers();
  const response = Response.json(payload);
  const readBody = vi.fn(() => body.promise);
  response.json = readBody;
  vi.stubGlobal('document', {querySelector: () => ({})});
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
  const load = fetchPrivateCourse(catalogue, abort.signal);
  const rejection = assert.rejects(load, {name: 'AbortError'});
  await Promise.resolve();
  assert.equal(readBody.mock.calls.length, 1);
  abort.abort();
  body.resolve(payload);
  await rejection;
});
