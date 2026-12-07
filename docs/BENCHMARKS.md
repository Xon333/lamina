# Hand rendering benchmark

## OMV results

The before build used `origin/main` at `f7646928`. The after build includes the baked studio map and immutable regional mesh caching. Both runs used the visible-draw probe on the same OMV host with an Intel Core i5-8265U, Node 24.22.3, and Chromium 156.0.8078.129 with SwiftShader.

The first visible Hand draw took 73.6% less time cold and 84.0% less time warm. The warm run reused all Hand meshes from the browser cache.

| Browser metric | Cold before | Cold after | Warm before | Warm after |
| --- | ---: | ---: | ---: | ---: |
| Page load (ms) | 536.7 | 512.3 | 49.1 | 35.9 |
| First contentful paint (ms) | 652.0 | 644.0 | 140.0 | 120.0 |
| First WebGL draw (ms) | 481.5 | 930.9 | 387.1 | 580.5 |
| First visible Hand draw (ms) | 3,522.3 | 930.9 | 3,625.8 | 580.5 |
| Hand region ready (ms) | 3,522.4 | 931.1 | 3,625.8 | 580.5 |
| JS and CSS transfer (bytes) | 1,054,806 | 1,063,754 | 0 | 0 |
| Mesh transfer (bytes) | 1,094,299 | 1,094,299 | 1,094,299 | 0 |

| Build output | Before (bytes) | After (bytes) |
| --- | ---: | ---: |
| Total | 96,690,630 | 96,699,649 |
| JavaScript | 1,018,380 | 1,027,100 |
| CSS | 81,999 | 82,227 |
| Raw mesh chunks | 59,546,744 | 59,546,744 |
| Gzip mesh chunks | 33,707,268 | 33,707,268 |

## Repeat the measurement

Use the OMV worktree with Node 24, the installed system Chromium, and dependencies from `t3-check -- npm ci`.

```sh
t3-check -- env ATLAS_SOFTWARE_GL=1 mise exec node@24 -- npm run --silent bench:baseline
```

The script reports the Git revision, worktree status, machine, browser version, and raw samples as JSON. It runs one production build and measures wall time around `npm run build`, including npm startup and copying public assets. Payload figures count exact file bytes in `dist/`. The mesh totals count both raw and gzip files on disk.

Headless Chromium opens the build on a loopback server at 1440 × 1000 with SwiftShader. The results show medians from five cold and warm pairs per build. Each run opens the chooser, then clicks **Hand**. A cold run starts in a fresh browser context. A warm run opens a new document in the same context and reuses its HTTP cache. The pairs share the browser process and host filesystem cache.

| Metric | Measurement |
| --- | --- |
| Page load | Navigation start to the document's `loadEventEnd`. |
| First contentful paint | Navigation start to the chooser's first contentful paint. |
| First WebGL draw | Hand click to the first triangle draw, including offscreen lighting. |
| First visible Hand draw | Hand click to the first triangle draw submitted to the Hand canvas's default framebuffer. |
| Region ready | Hand click until the renderer reports ready, exposes visible parts, and has submitted a visible draw. |
| Transfer bytes | Browser Resource Timing bytes for bundles and meshes at region ready. Browser cache hits can report zero. |

Use the medians to compare runs on the same host and browser.

## Verify the studio lighting bake

Use the same SwiftShader Chromium and locked Three.js dependency. Run the command without `--check` to regenerate the data.

```sh
t3-check -- env ATLAS_SOFTWARE_GL=1 mise exec node@24 -- node scripts/bake-studio-lighting.mjs --check
```
