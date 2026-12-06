import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readdir, stat} from 'node:fs/promises';
import {cpus, release} from 'node:os';
import path from 'node:path';
import {launchAtlasBrowser, startAtlasServer} from './headless-atlas.mjs';

const root = path.resolve(import.meta.dirname, '..');
const viewport = {width: 1440, height: 1000};
const region = 'hand';
const pairs = 5;
const round = (ms) => Math.round(ms * 10) / 10;

async function payloadSizes() {
  const dist = path.join(root, 'dist');
  const categories = {
    total: {bytes: 0, files: 0},
    js: {bytes: 0, files: 0},
    css: {bytes: 0, files: 0},
    meshRaw: {bytes: 0, files: 0},
    meshGzip: {bytes: 0, files: 0},
    other: {bytes: 0, files: 0},
  };
  for (const entry of await readdir(dist, {recursive: true, withFileTypes: true})) {
    if (!entry.isFile()) continue;
    const bytes = (await stat(path.join(entry.parentPath, entry.name))).size;
    const category =
      Object.entries({js: '.js', css: '.css', meshRaw: '.bin', meshGzip: '.bin.gz'}).find(
        ([, suffix]) => entry.name.endsWith(suffix),
      )?.[0] ?? 'other';
    for (const bucket of [categories.total, categories[category]]) {
      bucket.bytes += bytes;
      bucket.files++;
    }
  }
  return categories;
}

function installRegionProbe(regionId) {
  const timing = (window.__laminaBenchmark = {
    click: null,
    firstWebglDraw: null,
    firstDraw: null,
    allChunksLoaded: null,
    ready: null,
  });
  const sceneElement = () => document.querySelector(`main[data-region="${regionId}"] .scene`);
  const markReady = () => {
    const scene = sceneElement();
    if (timing.allChunksLoaded === null && scene?.dataset.loadState === 'ready')
      timing.allChunksLoaded = performance.now();
    if (
      timing.ready === null &&
      timing.firstDraw !== null &&
      scene?.dataset.loadState === 'ready' &&
      Number(scene.dataset.visibleParts) > 0
    )
      timing.ready = performance.now();
  };
  document.addEventListener(
    'click',
    (event) => {
      const link = event.target.closest?.('a[href]');
      if (link && new URLSearchParams(link.hash.slice(1)).get('region') === regionId)
        timing.click = performance.now();
    },
    {capture: true},
  );
  const observer = new MutationObserver(markReady);
  observer.observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-load-state', 'data-visible-parts'],
  });
  const offscreen = new WeakMap();
  for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext].filter(
    Boolean,
  )) {
    const bind = Object.getOwnPropertyDescriptor(type.prototype, 'bindFramebuffer')?.value;
    if (!bind) continue;
    type.prototype.bindFramebuffer = function (target, buffer) {
      if (target === this.FRAMEBUFFER || target === this.DRAW_FRAMEBUFFER)
        offscreen.set(this, buffer !== null);
      return bind.call(this, target, buffer);
    };
    for (const [name, countIndex] of [
      ['drawArrays', 2],
      ['drawElements', 1],
      ['drawArraysInstanced', 2],
      ['drawElementsInstanced', 1],
    ]) {
      if (!Object.hasOwn(type.prototype, name)) continue;
      const draw = type.prototype[name];
      type.prototype[name] = function (...args) {
        const result = draw.apply(this, args);
        if (
          timing.click !== null &&
          timing.firstDraw === null &&
          args[0] === this.TRIANGLES &&
          args[countIndex] > 0
        ) {
          timing.firstWebglDraw ??= performance.now();
          if (!offscreen.get(this) && this.canvas === sceneElement()?.querySelector('canvas')) {
            timing.firstDraw = performance.now();
            markReady();
          }
        }
        return result;
      };
    }
  }
}

async function measure(page, base) {
  const response = await page.goto(base, {waitUntil: 'load'});
  assert.ok(response?.ok(), 'Production page must load');
  const link = page.getByRole('link', {name: 'Hand', exact: true});
  await link.waitFor({state: 'visible'});
  await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
  await link.click();
  await page.waitForFunction(() => {
    const {click, ready} = window.__laminaBenchmark;
    if (click === null) throw new Error('The benchmark did not capture the region click');
    return ready !== null;
  });
  const {timings, bundles, meshes, catalogue, total, startup} = await page.evaluate(() => {
    const {click, firstWebglDraw, firstDraw, allChunksLoaded, ready} = window.__laminaBenchmark;
    const navigation = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource');
    const transfer = (entries) => entries.reduce((sum, entry) => sum + entry.transferSize, 0);
    const observed = (pattern) =>
      resources.filter((entry) => pattern.test(new URL(entry.name).pathname));
    const meshEntries = observed(/^\/models\/.*\.bin(?:\.gz)?$/);
    const bundleEntries = observed(/^\/assets\/.*\.(?:js|css)$/);
    return {
      timings: {
        pageLoadMs: navigation.loadEventEnd,
        firstRenderMs: performance.getEntriesByName('first-contentful-paint')[0].startTime,
        firstWebglDrawMs: firstWebglDraw - click,
        firstRegionDrawMs: firstDraw - click,
        firstMeshRequestMs: Math.min(...meshEntries.map((entry) => entry.startTime)) - click,
        lastMeshResponseMs: Math.max(...meshEntries.map((entry) => entry.responseEnd)) - click,
        allChunksLoadedMs: allChunksLoaded - click,
        regionLoadMs: ready - click,
      },
      bundles: {
        requests: bundleEntries.length,
        bytes: transfer(bundleEntries),
        startupBytes: transfer(bundleEntries.filter((entry) => entry.startTime < click)),
      },
      meshes: {
        requests: meshEntries.length,
        gzipRequests: meshEntries.filter((entry) => entry.name.endsWith('.gz')).length,
        bytes: transfer(meshEntries),
        bodyBytes: meshEntries.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      },
      catalogue: transfer(observed(/^\/models\/atlas\.json$/)),
      total: navigation.transferSize + transfer(resources),
      startup:
        navigation.transferSize + transfer(resources.filter((entry) => entry.startTime < click)),
    };
  });
  for (const [name, ms] of Object.entries(timings))
    assert.ok(ms > 0 && Number.isFinite(ms), `Missing ${name} observation`);
  assert.ok(bundles.requests > 0 && meshes.requests > 0, 'Observe real bundle and mesh requests');
  return {
    ...Object.fromEntries(Object.entries(timings).map(([name, ms]) => [name, round(ms)])),
    bundleTransferBytes: bundles.bytes,
    startupBundleTransferBytes: bundles.startupBytes,
    meshTransferBytes: meshes.bytes,
    meshBodyBytes: meshes.bodyBytes,
    catalogueTransferBytes: catalogue,
    totalTransferBytes: total,
    startupTransferBytes: startup,
    meshRequests: meshes.requests,
    gzipMeshRequests: meshes.gzipRequests,
  };
}

const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
const report = {
  measuredAt: new Date().toISOString(),
  commit: git('rev-parse', 'HEAD'),
  dirty: Boolean(git('status', '--porcelain')),
  machine: {
    platform: process.platform,
    arch: process.arch,
    kernel: release(),
    cpu: cpus()[0].model,
  },
  node: process.version,
  softwareGL: process.env.ATLAS_SOFTWARE_GL === '1',
  region,
  viewport,
};
const started = performance.now();
execFileSync('npm', ['run', 'build'], {cwd: root, stdio: ['ignore', 2, 'inherit']});
report.buildMs = round(performance.now() - started);
report.payload = await payloadSizes();

const {server, base} = await startAtlasServer();
const samples = {cold: [], warm: []};
let browser;
try {
  browser = await launchAtlasBrowser();
  report.chromium = browser.version();
  for (let pair = 0; pair < pairs; pair++) {
    const context = await browser.newContext({
      viewport,
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(60_000);
      await page.addInitScript(installRegionProbe, region);
      samples.cold.push(await measure(page, base));
      await page.goto('about:blank');
      samples.warm.push(await measure(page, base));
    } finally {
      await context.close();
    }
  }
} finally {
  try {
    await browser?.close();
  } finally {
    await server[Symbol.asyncDispose]();
  }
}
report.samples = samples;
report.median = Object.fromEntries(
  Object.entries(samples).map(([cache, runs]) => [
    cache,
    Object.fromEntries(
      Object.keys(runs[0]).map((key) => [
        key,
        runs.map((run) => run[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)],
      ]),
    ),
  ]),
);
console.log(JSON.stringify(report, null, 2));
