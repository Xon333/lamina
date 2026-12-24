# Lamina

Public anatomy atlas (`Xon333/lamina`, deployed at `lamina.otishz.com`); follow [PROJECT-STANDARD](https://github.com/Xon333/fleet-foundation/blob/main/docs/policy/PROJECT-STANDARD.md). Coordinate writers and preserve unrelated work; keep Mac sync paused during source work.

Own renderer/UI, regional loading, contextual highlights, explicit Full Explorer, private runtime, and course consumer. Keep catalogue IDs, CC BY 4.0 BodyParts3D attribution in `public/ATTRIBUTION.md`, and [course contracts](docs/course-runtime.md). Authors keep content; Vault0S is independent.

See [docs/index.md](docs/index.md) for documentation, and `README.md` and `package.json` for scripts (`npm run verify`, `npm run build`, `npm run test:browser`, `npm run serve:private`). Wrap heavy OMV checks with `t3-check --`. Builds replace `dist/`; private OMV services use immutable releases and external runtime—verify live controls before deploying.

Exclude private inputs and host-local settings from Git and public builds. For prose-only edits, check meaning and links and skip build/deploy.
