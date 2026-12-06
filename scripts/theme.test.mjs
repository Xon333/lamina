import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'vitest';

const readCss = (file) =>
  readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function luminance(hex) {
  assert.match(hex ?? '', /^#[\da-f]{6}$/i, 'Expected an sRGB hex colour');
  const [red, green, blue] = hex
    .slice(1)
    .match(/../g)
    .map((value) => {
      const channel = Number.parseInt(value, 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

test('dark and light theme tokens meet text and focus contrast minimums', () => {
  const css = readCss('../app/globals.css');
  const light = css.match(/:root\s*\{([^}]+)\}/)?.[1];
  const dark = css.match(/:root\.dark\s*\{([^}]+)\}/)?.[1];
  assert.ok(light && dark);
  for (const [theme, declarations] of [
    ['light', light],
    ['dark', light + dark],
  ]) {
    const colours = new Map(
      Array.from(declarations.matchAll(/--([\w-]+):\s*([^;]+);/g), ([, name, value]) => [
        name,
        value.trim(),
      ]),
    );
    if (theme === 'dark')
      for (const surface of ['background', 'surface', 'surface-strong', 'surface-inset'])
        assert.ok(luminance(colours.get(surface)) < 0.1, surface + ' must stay dark');

    for (const [ink, surface, minimum = 4.5] of [
      ['foreground', 'background'],
      ['foreground', 'surface'],
      ['muted-foreground', 'surface'],
      ['muted-foreground', 'surface-strong'],
      ['muted-foreground', 'surface-inset'],
      ['primary', 'surface'],
      ['primary-foreground', 'primary'],
      ['primary-foreground', 'primary-hover'],
      ['selection-foreground', 'selection-background'],
      ['evidence-foreground', 'surface'],
      ['ring', 'surface', 3],
      ['ring', 'surface-inset', 3],
    ]) {
      const a = luminance(colours.get(ink));
      const b = luminance(colours.get(surface));
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      assert.ok(ratio >= minimum, [theme, ink, surface, ratio.toFixed(2), minimum].join(' / '));
    }
  }
});

test('forced colours keep a visible system-colour outline on the search group', () => {
  const css = readCss('../app/study-layout.css');
  const forced = css.match(
    /@media\s*\(forced-colors:\s*active\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/,
  )?.[1];
  assert.ok(forced, 'Expected a forced-colours media rule');
  const focus = forced.match(
    /\.search-panel\s+\[data-slot=['"]input-group['"]\]:focus-within\s*\{([^}]+)\}/,
  )?.[1];
  assert.ok(focus, 'Expected a focus outline on the search group');
  assert.match(focus, /\boutline:\s*2px\s+solid\s+Highlight\s*;/i);
});
