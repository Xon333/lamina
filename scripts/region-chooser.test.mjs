// @vitest-environment happy-dom
import assert from 'node:assert/strict';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, test, vi} from 'vitest';
import {RegionChooser} from '../app/region-ui.tsx';

let container, root, details, summary, wrist, outside, navigate;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  navigate = vi.fn();
  await act(() =>
    root.render(
      createElement(RegionChooser, {
        regions: [{id: 'wrist', label: 'Wrist', elements: []}],
        course: null,
        loading: false,
        error: '',
        pending: false,
        courseStatus: 'unavailable',
        onNavigate: navigate,
      }),
    ),
  );
  wrist = container.querySelector('a[href^="#region=wrist"]');
  details = wrist.closest('details');
  summary = details.querySelector('summary');
  outside = container.querySelector('.theme-toggle');
  details.open = true;
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

test('a joint link remains available when the summary blurs before the click', () => {
  summary.focus();
  wrist.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
  summary.dispatchEvent(new FocusEvent('focusout', {bubbles: true, relatedTarget: null}));

  assert.equal(details.open, true);
  wrist.click();
  assert.deepEqual(navigate.mock.calls, [[{mode: 'region', regionId: 'wrist', side: 'both'}]]);
});

test('pressing outside closes the joint menu even after focus is lost', () => {
  container.querySelector('h1').dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
  assert.equal(details.open, false);
});

test('Escape closes the joint menu and returns focus to the summary', () => {
  wrist.focus();
  wrist.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  assert.equal(details.open, false);
  assert.equal(document.activeElement, summary);
});

test('Escape closes the joint menu without moving outside focus', () => {
  outside.focus();
  outside.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  assert.equal(details.open, false);
  assert.equal(document.activeElement, outside);
});

test('moving focus within the joint menu keeps it open and moving out closes it', () => {
  summary.focus();
  wrist.focus();
  assert.equal(details.open, true);
  outside.focus();
  assert.equal(details.open, false);
});
