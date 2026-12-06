import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'vitest';

test('the public page advertises a usable ICO fallback before the SVG icon', () => {
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const iconLinks = html.match(/<link\b[^>]*\brel=["']icon["'][^>]*>/gi) ?? [];
  const fallback = iconLinks.findIndex((link) => /\bhref=["']\/favicon\.ico["']/.test(link));
  const svg = iconLinks.findIndex((link) => /\bhref=["']\/favicon\.svg["']/.test(link));
  assert.ok(fallback >= 0 && svg > fallback);

  const ico = readFileSync(new URL('../public/favicon.ico', import.meta.url));
  assert.equal(ico.readUInt32LE(0), 0x00010000, 'ICO file header');
  const count = ico.readUInt16LE(4);
  const directoryEnd = 6 + count * 16;
  assert.ok(count > 0 && directoryEnd < ico.length, 'ICO directory and image data');
  const entries = Array.from({length: count}, (_, i) => 6 + i * 16);
  const fallbackImage = entries.find((entry) => ico[entry] === 32 && ico[entry + 1] === 32);
  assert.ok(fallbackImage, 'ICO contains a 32 × 32 image');
  const length = ico.readUInt32LE(fallbackImage + 8);
  const offset = ico.readUInt32LE(fallbackImage + 12);
  assert.ok(length > 0 && offset >= directoryEnd && offset + length <= ico.length);
  assert.match(iconLinks[fallback], /\bsizes=["']32x32["']/);
  assert.match(readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8'), /<svg\b/);
});
