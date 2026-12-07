# Lamina baseline

## OMV baseline

Measured on 2026-12-06 at 22:56 UTC from clean commit `53af6b5180a68a26be56c3650814a22318a4b6a7`. OMV used Debian 13 x86-64, Linux `7.1.8+deb13-amd64`, an Intel Core i5-8265U, Node 24.22.3, and Chromium 156.0.8078.129 with SwiftShader.

The production build took **2,235.7 ms**.

| Output | Files | Bytes |
| --- | ---: | ---: |
| Total | 514 | 96,690,630 |
| JavaScript | 5 | 1,018,380 |
| CSS | 1 | 81,999 |
| Raw mesh chunks | 250 | 59,546,744 |
| Gzip mesh chunks | 250 | 33,707,268 |
| Other assets and HTML | 8 | 2,336,239 |

| Browser metric | Cold median | Warm median |
| --- | ---: | ---: |
| Page load (ms) | 580.4 | 213.5 |
| First render (ms) | 732 | 308 |
| First WebGL draw (ms) | 497.8 | 370.8 |
| Hand region ready (ms) | 3,771.1 | 3,715.6 |
| JS and CSS transfer (bytes) | 1,054,806 | 0 |
| Mesh transfer (bytes) | 1,094,299 | 1,094,299 |

## Repeat the measurement

Use the OMV worktree with Node 24, the installed system Chromium, and dependencies from `t3-check -- npm ci`.

```sh
t3-check -- env ATLAS_SOFTWARE_GL=1 mise exec node@24 -- npm run --silent bench:baseline
```

The script reports the Git revision, worktree status, machine, browser version, and raw samples as JSON. It runs one production build and measures wall time around `npm run build`, including npm startup and copying public assets. Payload figures count exact file bytes in `dist/`. The mesh totals count both raw and gzip files on disk.

Headless Chromium opens the build on a loopback server at 1440 × 1000 with SwiftShader. Each of five pairs opens the chooser, then clicks **Hand**. The cold run starts in a fresh browser context. The warm run opens a new document in the same context and lets Chromium use the normal HTTP cache. The pairs share the browser process and host filesystem cache. The server uses immutable caching for hashed bundles and region meshes. The historical baseline above used revalidation for meshes.

| Metric | Measurement |
| --- | --- |
| Page load | Navigation start to the document's `loadEventEnd`. |
| First render | Navigation start to the chooser's First Contentful Paint. |
| First WebGL draw | Hand click to the first triangle draw. The historical baseline counted offscreen lighting draws here. |
| First region draw | Hand click to the first triangle draw submitted to the visible Hand canvas. |
| Region ready | Hand click until the renderer reports ready, exposes visible parts, and has submitted a visible draw. |
| Transfer bytes | Browser Resource Timing bytes at region ready. The report lists bundles, meshes, the catalogue, and total transfer. Browser cache hits can report zero. |

Use the medians to compare runs on the same host and browser.
