import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, test} from 'vitest';
import {SYSTEMS} from '../app/anatomy.ts';
import {StructureStudyCard} from '../app/structure-study.tsx';
import {
  readStudySet,
  setStudyBookmark,
  studyContext,
  STUDY_STORAGE_PREFIX,
} from '../app/structure-study-data.ts';

const atlas = JSON.parse(
  readFileSync(new URL('../public/models/atlas.json', import.meta.url), 'utf8'),
);
const openstaxPages = 'https://openstax.org/books/anatomy-and-physiology-2e/pages/';

test('sided anatomy notes use the same side for related structures', () => {
  const part = atlas.parts.find((item) => item.name === 'Right second rib');
  const concept = atlas.concepts.find((item) => item.id === part.conceptId);
  const study = studyContext(atlas, concept, part);
  expect(study.text).toContain('sternal angle');
  expect(study.source.href).toContain('7-4-the-thoracic-cage');
  expect(study.openstaxHref).toBe(openstaxPages + '7-4-the-thoracic-cage');
  const cartilage = study.related.find((item) => item.concept.id === 'FMA7703');
  expect(atlas.parts.find((item) => item.id === cartilage.meshId).name).toBe(
    'Right second costal cartilage',
  );
  const sternum = study.related.find((item) => item.concept.id === 'FMA7485');
  expect(sternum.meshId).toBeUndefined();
});

test('uncurated connections use complete catalogue membership', () => {
  const part = atlas.parts.find((item) => item.name === 'Left ulnar vein');
  const concept = atlas.concepts.find((item) => item.id === part.conceptId);
  const study = studyContext(atlas, concept, part);
  expect(study.isConnection).toBe(false);
  expect(study.openstaxHref).toBe(openstaxPages + '20-5-circulatory-pathways');
  expect(study.related.length).toBeGreaterThan(0);
  expect(study.related.every((item) => item.concept.elements.includes(part.id))).toBe(true);
});

test.each([
  ['skin', '5-2-accessory-structures-of-the-skin'],
  ['diaphragm', '22-3-the-process-of-breathing'],
  ['liver', '23-6-accessory-organs-in-digestion-the-liver-pancreas-and-gallbladder'],
])('uses the curated OpenStax chapter for %s', (name, chapter) => {
  const concept = atlas.concepts.find((item) => item.name === name);
  const study = studyContext(atlas, concept);
  expect(study.source).toEqual({label: 'OpenStax', href: openstaxPages + chapter});
  expect(study.openstaxHref).toBe(openstaxPages + chapter);
});

test.each([
  ['Left maxilla', 'skeletal', '7-2-the-skull'],
  ['Fifth lumbar vertebra', 'skeletal', '7-3-the-vertebral-column'],
  ['Sternum', 'skeletal', '7-4-the-thoracic-cage'],
  ['Right scapula', 'skeletal', '8-1-the-pectoral-girdle'],
  ['Distal phalanx of left index finger', 'skeletal', '8-2-bones-of-the-upper-limb'],
  ['Distal phalanx of left second toe', 'skeletal', '8-4-bones-of-the-lower-limb'],
  ['Right hip bone', 'skeletal', '8-3-the-pelvic-girdle-and-pelvis'],
  ['Right long plantar ligament', 'connective', '9-4-synovial-joints'],
  ['Left oculomotor nerve', 'nervous', '13-4-the-peripheral-nervous-system'],
  ['Cerebellum', 'nervous', '13-2-the-central-nervous-system'],
  ['Right lung', 'respiratory', '22-2-the-lungs'],
  ['Left main bronchus', 'respiratory', '22-1-organs-and-structures-of-the-respiratory-system'],
  ['Transverse colon', 'digestive', '23-5-the-small-and-large-intestines'],
  ['Left kidney', 'urinary', '25-3-gross-anatomy-of-the-kidney'],
])('uses the matching OpenStax chapter for %s', (name, system, chapter) => {
  const part = {id: 'FJ1', name, system};
  const concept = {id: 'FMA1', name, elements: [part.id]};
  expect(studyContext({parts: [part], concepts: [concept]}, concept).openstaxHref).toBe(
    openstaxPages + chapter,
  );
});

const systemFallbacks = {
  skeletal: '6-1-the-functions-of-the-skeletal-system',
  muscular: '10-2-skeletal-muscle',
  cardiac: '19-1-heart-anatomy',
  sensory: '14-1-sensory-perception',
  arterial: '20-5-circulatory-pathways',
  venous: '20-5-circulatory-pathways',
  nervous: '12-1-basic-structure-and-function-of-the-nervous-system',
  respiratory: '22-1-organs-and-structures-of-the-respiratory-system',
  digestive: '23-1-overview-of-the-digestive-system',
  urinary: '25-2-gross-anatomy-of-urine-transport',
  lymphatic: '21-1-anatomy-of-the-lymphatic-and-immune-systems',
  endocrine: '17-1-an-overview-of-the-endocrine-system',
  reproductive: '27-1-anatomy-and-physiology-of-the-testicular-reproductive-system',
  integumentary: '5-1-layers-of-the-skin',
  connective: '4-3-connective-tissue-supports-and-protects',
};

test('uncurated structures fall back by the concept’s first mesh system or for the selected mesh', () => {
  const name = 'Uncurated structure';
  const other = {id: 'FJ2', name, system: 'cardiac'};
  const concept = {id: 'FMA1', name, elements: ['FJ1', other.id]};
  for (const {id} of SYSTEMS) {
    const part = {id: 'FJ1', name, system: id};
    const fixture = {parts: [other, part], concepts: [concept]};
    expect(studyContext(fixture, concept).openstaxHref, id).toBe(
      openstaxPages + systemFallbacks[id],
    );
  }
  const mixed = {parts: [other, {id: 'FJ1', name, system: 'skeletal'}], concepts: [concept]};
  expect(studyContext(mixed, concept, other).openstaxHref).toBe(
    openstaxPages + systemFallbacks.cardiac,
  );
});

test('study cards render the matching chapter and keep their separate teaching and model links', () => {
  const noop = () => {};
  for (const [meshId, chapter] of [
    ['FJ1486M', '11-5-muscles-of-the-pectoral-girdle-and-upper-limbs'],
    ['FJ2260', '20-5-circulatory-pathways'],
    ['FJ3179', '8-4-bones-of-the-lower-limb'],
    ['FJ3183', '8-2-bones-of-the-upper-limb'],
  ]) {
    const part = atlas.parts.find((item) => item.id === meshId);
    const target = atlas.concepts.find((item) => item.id === part.conceptId);
    const html = renderToStaticMarkup(
      createElement(StructureStudyCard, {
        atlas,
        target,
        meshId,
        selectedParts: [part],
        isolate: false,
        onIsolate: noop,
        onClear: noop,
        onPart: noop,
        onChoose: noop,
      }),
    );
    const links = Array.from(
      html.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([^<]*)/g),
      ([, href, label]) => [label.trim(), href],
    );
    expect(links, part.name).toEqual([
      ['BodyParts3D', 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html'],
      ['OpenStax', openstaxPages + chapter],
      ...(meshId === 'FJ1486M'
        ? [['TeachMeAnatomy', 'https://teachmeanatomy.info/upper-limb/muscles/upper-arm/']]
        : []),
    ]);
  }
});

test('bookmarks retain public identifiers and deduplicate the same mesh across concepts', () => {
  const keys = new Map();
  const storage = {
    get length() {
      return keys.size;
    },
    key: (index) => Array.from(keys.keys())[index] ?? null,
    getItem: (key) => keys.get(key) ?? null,
    setItem: (key, value) => keys.set(key, value),
    removeItem: (key) => keys.delete(key),
  };
  setStudyBookmark(storage, {structureId: 'FMA13303', meshId: 'FJ3262'}, true);
  setStudyBookmark(storage, {structureId: 'FMA23131', meshId: 'FJ3262'}, true);
  setStudyBookmark(storage, {structureId: 'FMA7620'}, true);
  keys.set(STUDY_STORAGE_PREFIX + 'FJ3229', 'private-selection');
  keys.set('other-site-key', 'ignored');
  expect(readStudySet(storage)).toEqual([
    {structureId: 'FMA23131', meshId: 'FJ3262'},
    {structureId: 'FMA7620'},
  ]);
  expect(() => setStudyBookmark(storage, {structureId: 'private-selection'}, true)).toThrow();
  setStudyBookmark(storage, {structureId: 'FMA13303', meshId: 'FJ3262'}, false);
  expect(readStudySet(storage)).toEqual([{structureId: 'FMA7620'}]);
  expect(keys.get('other-site-key')).toBe('ignored');
});
