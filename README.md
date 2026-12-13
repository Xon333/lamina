# Lamina

Interactive regional 3D human anatomy atlas built with React, Three.js, and BodyParts3D.

[Public Lamina](https://lamina.otishz.com) runs on Cloudflare Workers. Private UNI is parked. Lamina retains the [course consumer and recovery requirements](docs/course-runtime.md#recovering-uni) and the [AnatoBase study roadmap](docs/uni-anatomy-roadmap.md).

| Region chooser (dark) | Regional study view (light) |
| --- | --- |
| ![Lamina dark-mode region chooser](docs/assets/lamina-home.png) | ![Lamina thorax study view with Azure highlight and study card](docs/assets/lamina-study.png) |

## Features

- **Region-first loading** · Opens without WebGL or geometry downloads; each region fetches only its own mesh partitions.
- **2,234 selectable meshes** · Covers **15 anatomical systems** and **3,432 named concepts** from BodyParts3D 4.0.
- **Structures & study cards** · Select any structure to tint it in **Azure** (or **Carmine** / **Amber**) and inspect its ID, groups, and OpenStax reference link.
- **Fast scene controls** · Toggle **L / R** sides, switch **Layers**, **Isolate** a structure, copy a direct `#region=...` link, or save items to a local study set.
- **Search & Full Body Explorer** · Search across the full catalogue by name or FMA/FJ ID, or launch Full Body Explorer for system layers and exploded views.
- **Dark mode by default** · Remembers your light or dark theme choice on the device.

## Run locally

Requires **Node.js 22.13+**. No API keys or accounts needed.

```sh
npm ci
npm run dev
```

Open `http://localhost:3016`. Run `npm run build` to emit the static site into `dist/`.

## Data & attribution

| Component | Source | License |
| --- | --- | --- |
| Application code | Lamina | [MIT](LICENSE) |
| 3D anatomy meshes | [BodyParts3D 4.0](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) (DBCLS) | [CC BY 4.0](public/ATTRIBUTION.md) |
| Study card references | [OpenStax Anatomy and Physiology 2e](https://openstax.org/details/books/anatomy-and-physiology-2e) | CC BY-NC-SA 4.0 |

> [!NOTE]
> Lamina is an educational anatomy explorer, not a diagnostic or surgical tool. BodyParts3D represents one adult male reference model and does not cover every anatomical variation.

## Deploy

Lamina builds to a static Vite bundle in `dist/` (~92 MiB total, ~32 MiB compressed `.bin.gz` geometry, largest file 3.8 MiB) using hash routes (`#region=...`).

- **Root-path static hosts:** Run `npm run build` and publish `dist/`.
- **Subpath hosts (e.g. GitHub Pages project site):** Set Vite `base` and prefix root-relative asset fetches with `import.meta.env.BASE_URL`, or attach a custom domain at `/`.

<details>
<summary>Validation & checks</summary>

Run `npm run verify` before committing. It runs docs, TypeScript, lint, formatting, Vitest, and synthetic course contract checks.

```sh
t3-check -- mise exec node@24 -- npm run verify
t3-check -- env ATLAS_SOFTWARE_GL=1 mise exec node@24 -- npm run verify:e2e
t3-check -- env ATLAS_SOFTWARE_GL=1 mise exec node@24 -- npm run --silent bench:baseline
```

- These commands use OMV's installed Chromium and software WebGL. Run `t3-check -- npm ci` once per fresh worktree. The E2E command also needs Python 3 for the exporter tests.
- `verify:e2e` builds `dist/`, compares its public assets byte-for-byte, and runs `test:browser` against a loopback server with course access disabled. The browser test prints its report directory under `$TMPDIR`.
- `test:browser` can also target a configured private runtime. Use `CHROMIUM_EXECUTABLE` to select Chromium and `PLAYWRIGHT_MODULE` to override the bundled Playwright client. See [the benchmark method and baseline](docs/BENCHMARKS.md).
- `npm run format` applies Oxfmt formatting.

</details>

<details>
<summary>Architecture & rebuilding geometry</summary>

- **Partitioned meshes:** Content-hashed regional/side files store each original mesh once (2,288,268 triangles preserved byte-for-byte).
- **On-demand rendering:** WebGL2 renders only on scene change, input, resize, or model arrival and disposes GPU buffers on navigation.
- **Rebuilding from upstream (optional):** Obtain the BodyParts3D OBJ archive and metadata tables, then run:

```sh
python3 scripts/convert-anatomy.py OBJ_DIRECTORY CONCEPT_MAP SYSTEM_MAP
node scripts/optimize-anatomy.mjs
node scripts/compress-models.mjs
node --experimental-strip-types scripts/partition-anatomy.mjs
```

</details>
