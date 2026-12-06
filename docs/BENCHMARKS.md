# Lamina baseline

## Repeat the measurement

Use the OMV worktree with Node 24, the installed system Chromium, and dependencies from `t3-check -- npm ci`.

```sh
t3-check -- env ATLAS_SOFTWARE_GL=1 mise exec node@24 -- npm run --silent bench:baseline
```

The script reports the Git revision, worktree status, machine, browser version, and raw samples as JSON. It runs one production build and measures wall time around `npm run build`, including npm startup and copying public assets. Payload figures count exact file bytes in `dist/`. The mesh totals count both raw and gzip files on disk.

Headless Chromium serves the build from an ephemeral loopback origin with 1440 × 1000 viewport and SwiftShader. Each of five pairs opens the chooser, then clicks **Hand**. The cold run starts in a fresh browser context. The warm run opens a new document in the same context and lets Chromium use the normal HTTP cache. The pairs share the browser process and host filesystem cache. The server caches hashed JS and CSS. Mesh responses use its normal revalidation headers.

| Metric | Measurement |
| --- | --- |
| Page load | Navigation start to the document's `loadEventEnd`. |
| First render | Navigation start to the chooser's First Contentful Paint. |
| First region draw | Hand click to the first nonempty WebGL triangle draw submitted. |
| Region ready | Hand click until the renderer reports ready, exposes visible parts, and has submitted a draw. |
| Transfer bytes | Browser Resource Timing bytes for JS/CSS bundles and separately for mesh responses. Cached responses can report zero. |

Use the medians to compare runs on the same host and browser. The browser timings cover loopback HTTP and software WebGL. They exclude WAN delivery and compositor or GPU presentation latency.
