import {EXPLANATIONS, type Atlas, type Concept, type Part, type SystemId} from './anatomy.ts';
import {partSide} from './study-region.ts';

export const OPENSTAX_BOOK_URL = 'https://openstax.org/details/books/anatomy-and-physiology-2e';

const textbookHref = (section: string) =>
  'https://openstax.org/books/anatomy-and-physiology-2e/pages/' + section;
const textbook = (section: string) => ({
  label: 'OpenStax',
  href: textbookHref(section),
});
const upperLimb = '8-2-bones-of-the-upper-limb';
const thorax = '7-4-the-thoracic-cage';
const accessoryOrgans = '23-6-accessory-organs-in-digestion-the-liver-pancreas-and-gallbladder';
const centralNervousSystem = '13-2-the-central-nervous-system';
const peripheralNervousSystem = '13-4-the-peripheral-nervous-system';
const respiratoryOrgans = '22-1-organs-and-structures-of-the-respiratory-system';
const urineTransport = '25-2-gross-anatomy-of-urine-transport';
const circulatoryPathways = '20-5-circulatory-pathways';
const synovialJoints = '9-4-synovial-joints';
const overviewChapters: Record<string, string> = {
  heart: '19-1-heart-anatomy',
  brain: centralNervousSystem,
  liver: accessoryOrgans,
  stomach: '23-4-the-stomach',
  spleen: '21-1-anatomy-of-the-lymphatic-and-immune-systems',
  pancreas: accessoryOrgans,
  'urinary bladder': urineTransport,
  trachea: respiratoryOrgans,
  diaphragm: '22-3-the-process-of-breathing',
};

const systemChapters: Record<SystemId, string> = {
  skeletal: '6-1-the-functions-of-the-skeletal-system',
  muscular: '10-2-skeletal-muscle',
  cardiac: overviewChapters.heart,
  sensory: '14-1-sensory-perception',
  arterial: circulatoryPathways,
  venous: circulatoryPathways,
  nervous: '12-1-basic-structure-and-function-of-the-nervous-system',
  respiratory: respiratoryOrgans,
  digestive: '23-1-overview-of-the-digestive-system',
  urinary: urineTransport,
  lymphatic: overviewChapters.spleen,
  endocrine: '17-1-an-overview-of-the-endocrine-system',
  reproductive: '27-1-anatomy-and-physiology-of-the-testicular-reproductive-system',
  integumentary: '5-1-layers-of-the-skin',
  connective: '4-3-connective-tissue-supports-and-protects',
};

const chapterRules: Partial<Record<SystemId, [RegExp, string][]>> = {
  skeletal: [
    [/\bjoints?\b/, synovialJoints],
    [/\b(?:skull|cranium|cranial|mandib(?:le|ular)|maxill(?:a|ary)|zygomatic)\b/, '7-2-the-skull'],
    [/\b(?:vertebr(?:a|ae|al)|sacr(?:um|al)|coccy(?:x|geal))\b/, '7-3-the-vertebral-column'],
    [/\b(?:ribs?|stern(?:um|al)|costal)\b/, thorax],
    [/\b(?:clavicl(?:e|es)|scapul(?:a|ae|ar))\b/, '8-1-the-pectoral-girdle'],
    [
      /\b(?:pelvis|pelvic girdle|ilium|ischium|pubis|hip bones?)\b/,
      '8-3-the-pelvic-girdle-and-pelvis',
    ],
    [
      /\b(?:fem(?:ur|oral)|patella|tibi(?:a|al)|fibul(?:a|ar)|tarsals?|metatarsals?|toes?|foot|feet)\b/,
      '8-4-bones-of-the-lower-limb',
    ],
    [
      /\b(?:humer(?:us|al)|radius|radial|uln(?:a|ar)|carpals?|metacarpals?|phalanx|phalanges)\b/,
      upperLimb,
    ],
  ],
  muscular: [
    [
      /\b(?:brachialis|coracobrachialis|biceps brachii|triceps brachii)\b/,
      '11-5-muscles-of-the-pectoral-girdle-and-upper-limbs',
    ],
  ],
  nervous: [
    [
      /\b(?:brain(?: ?stem)?|cerebr(?:um|al)|cerebell(?:um|ar)|spinal cord|medulla oblongata|pons)\b/,
      centralNervousSystem,
    ],
    [/\b(?:nerves?|gangli(?:on|a)|nerve plexus)\b/, peripheralNervousSystem],
  ],
  respiratory: [
    [/\b(?:lungs?|pulmonary lobes?)\b/, '22-2-the-lungs'],
    [
      /\b(?:bronch(?:us|i|ial|ioles?)|laryn(?:x|geal)|pharyn(?:x|geal)|trachea)\b/,
      respiratoryOrgans,
    ],
  ],
  digestive: [
    [/\b(?:liver|hepatic|pancrea(?:s|tic)|gallbladder|biliary)\b/, accessoryOrgans],
    [/\b(?:mouth|tongue|pharynx|esophagus)\b/, '23-3-the-mouth-pharynx-and-esophagus'],
    [
      /\b(?:intestines?|duodenum|jejunum|ileum|colon|cecum|appendix|rectum)\b/,
      '23-5-the-small-and-large-intestines',
    ],
  ],
  urinary: [[/\b(?:kidneys?|renal)\b/, '25-3-gross-anatomy-of-the-kidney']],
  connective: [[/\b(?:joints?|ligaments?)\b/, synovialJoints]],
};

function chapterForStructure(name: string, system?: SystemId) {
  if (!system) return '1-2-structural-organization-of-the-human-body';
  return (
    chapterRules[system]?.find(([pattern]) => pattern.test(name))?.[1] ?? systemChapters[system]
  );
}

type StudyNote = {text: string; related: string[]; source: {label: string; href: string}};
const notes: Record<string, StudyNote> = {
  skin: {
    text: 'Follow the contours of the face and scalp. The eyebrows and scalp hairs grow from follicles in the skin.',
    related: ['FMA54237', 'FMA54241'],
    source: textbook('5-2-accessory-structures-of-the-skin'),
  },
  humerus: {
    text: 'Follow the bone from its rounded head at the shoulder to the elbow, where it meets the radius and ulna.',
    related: ['FMA13394', 'FMA23463', 'FMA23466'],
    source: textbook(upperLimb),
  },
  'second rib': {
    text: 'Trace the second rib forward to its costal cartilage. The cartilage meets the sternum at the sternal angle, a landmark for counting ribs.',
    related: ['FMA7703', 'FMA7485'],
    source: textbook(thorax),
  },
  'second costal cartilage': {
    text: 'This cartilage joins the second rib to the sternum where the manubrium meets the body of the sternum.',
    related: ['FMA7620', 'FMA7486', 'FMA7487'],
    source: textbook(thorax),
  },
  brachialis: {
    text: 'Follow the brachialis from the humerus to the ulna. With the upper arm still, it draws the forearm up at the elbow.',
    related: ['FMA13303', 'FMA23466'],
    source: {
      label: 'TeachMeAnatomy',
      href: 'https://teachmeanatomy.info/upper-limb/muscles/upper-arm/',
    },
  },
  ulna: {
    text: 'At the elbow, the C-shaped notch of the ulna fits around the trochlea of the humerus. The olecranon forms the point of the elbow.',
    related: ['FMA13303', 'FMA23463'],
    source: textbook(upperLimb),
  },
  radius: {
    text: 'The radius lies on the thumb side of the forearm. Its head meets the humerus and the radial notch of the ulna at the elbow.',
    related: ['FMA13303', 'FMA23466'],
    source: textbook(upperLimb),
  },
  scaphoid: {
    text: 'Find the scaphoid on the thumb side of the wrist. It sits beside the lunate, and both bones meet the distal radius.',
    related: ['FMA23712', 'FMA23463'],
    source: textbook(upperLimb),
  },
};

function unsided(name: string) {
  return name
    .toLowerCase()
    .replace(/\b(?:left|right)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function studyContext(atlas: Atlas, concept: Concept, mesh?: Part) {
  const name = unsided(mesh?.name ?? concept.name);
  const note = notes[name];
  const elements = mesh ? [mesh.id] : concept.elements;
  const related = note
    ? note.related.flatMap((id) => atlas.concepts.find((item) => item.id === id) ?? [])
    : atlas.concepts
        .filter(
          (item) =>
            item.id !== concept.id &&
            item.elements.length > elements.length &&
            unsided(item.name) !== name &&
            elements.every((id) => item.elements.includes(id)),
        )
        .sort((a, b) => a.elements.length - b.elements.length || a.name.localeCompare(b.name))
        .slice(0, 2);
  const firstPart = mesh ?? atlas.parts.find((part) => part.id === elements[0]);
  const side = elements.length === 1 && firstPart ? partSide(firstPart) : undefined;
  const overviewChapter = overviewChapters[name];
  const source = note?.source ?? (overviewChapter ? textbook(overviewChapter) : undefined);
  return {
    text: note?.text ?? EXPLANATIONS[name],
    source,
    openstaxHref:
      source?.label === 'OpenStax'
        ? source.href
        : textbookHref(overviewChapter ?? chapterForStructure(name, firstPart?.system)),
    isConnection: !!note,
    related: related.map((item) => {
      const sided =
        side && note && item.elements.length === 2
          ? atlas.parts.filter((part) => item.elements.includes(part.id) && partSide(part) === side)
          : [];
      return {concept: item, meshId: sided.length === 1 ? sided[0].id : undefined};
    }),
  };
}

export interface SavedStructure {
  structureId: string;
  meshId?: string;
}

export const STUDY_STORAGE_PREFIX = 'human-atlas.study.v1.';
const conceptId = /^FMA\d+$/;
const meshId = /^FJ\d+M?$/;

export function readStudySet(storage: Storage): SavedStructure[] {
  const entries: SavedStructure[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(STUDY_STORAGE_PREFIX)) continue;
    const id = key.slice(STUDY_STORAGE_PREFIX.length);
    const value = storage.getItem(key);
    if (!value || !conceptId.test(value)) continue;
    if (meshId.test(id)) entries.push({structureId: value, meshId: id});
    else if (id === value) entries.push({structureId: id});
  }
  return entries;
}

export function setStudyBookmark(storage: Storage, entry: SavedStructure, saved: boolean) {
  if (
    !conceptId.test(entry.structureId) ||
    (entry.meshId !== undefined && !meshId.test(entry.meshId))
  ) {
    throw new Error('Invalid public catalogue identifier');
  }
  const key = STUDY_STORAGE_PREFIX + (entry.meshId ?? entry.structureId);
  if (saved) storage.setItem(key, entry.structureId);
  else storage.removeItem(key);
}
