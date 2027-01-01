import {
  encodeCourseText,
  hasControlCharacters,
  spaceoRoute,
  validateCanonicalNoteUrl,
  validateSpaceOPath,
  type CourseLinks,
  type NoteSource,
} from './course.ts';

export class CourseSourceLinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CourseSourceLinkError';
  }
}

function requireSourceLink(condition: unknown, message: string): asserts condition {
  if (!condition) throw new CourseSourceLinkError(message);
}

function sourceText(value: string, label: string): string {
  requireSourceLink(
    value.trim().length > 0 && !hasControlCharacters(value),
    `${label}: invalid value`,
  );
  return value;
}

export function noteSourceLinks(
  note: NoteSource,
  links: CourseLinks,
): {native: string | null; browser: string | null; heading: string} {
  if (note.canonicalUrl !== undefined) {
    const native = validateCanonicalNoteUrl(note.canonicalUrl);
    const file = new URL(native).searchParams.get('file')!;
    const anchor = file.indexOf('#');
    return {native, browser: null, heading: anchor < 0 ? file : file.slice(anchor + 1)};
  }
  let native: string | null = null,
    browser: string | null = null;
  try {
    if (links.vaultName)
      native = obsidianUrl(note.path, links.vaultName, {
        heading: note.heading,
        vaultRoot: links.vaultRoot,
      });
  } catch {}
  try {
    if (links.noteBaseUrl) browser = spaceoSourceUrl(note.route, links.noteBaseUrl);
  } catch {}
  return {native, browser, heading: note.heading};
}

export function obsidianUrl(
  path: string,
  vaultName: string,
  options: {heading?: string; page?: number; vaultRoot?: string} = {},
): string {
  validateSpaceOPath(path);
  sourceText(vaultName, 'Vault name');
  const root = options.vaultRoot ?? 'Notes';
  requireSourceLink(
    root === '' ||
      (root.split('/').every((part) => part && part !== '.' && part !== '..') &&
        !root.includes('\\') &&
        !hasControlCharacters(root)),
    'Invalid repository-relative vault root',
  );
  requireSourceLink(
    !root || path.startsWith(`${root}/`),
    'Source is outside the configured vault root',
  );
  let file = root ? path.slice(root.length + 1) : path;
  requireSourceLink(
    !(options.heading !== undefined && options.page !== undefined),
    'A source cannot have both a heading and a page',
  );
  if (options.heading !== undefined) file += `#${sourceText(options.heading, 'Heading')}`;
  if (options.page !== undefined) {
    requireSourceLink(Number.isSafeInteger(options.page) && options.page > 0, 'Invalid PDF page');
    file += `#page=${options.page}`;
  }
  return `obsidian://open?vault=${encodeCourseText(vaultName)}&file=${encodeCourseText(file)}`;
}
export function spaceoSourceUrl(route: string, baseUrl: string): string {
  const segments = route.split('#');
  requireSourceLink(segments.length <= 2, 'Invalid source route');
  let path: string;
  let heading: string | undefined;
  try {
    path = decodeURIComponent(segments[0]);
    if (segments[1] !== undefined && !segments[1].startsWith('page='))
      heading = decodeURIComponent(segments[1]);
  } catch {
    throw new CourseSourceLinkError('Invalid source route encoding');
  }
  const page = segments[1]?.startsWith('page=') ? Number(segments[1].slice(5)) : undefined;
  requireSourceLink(
    route === spaceoRoute(path, {heading, page}),
    'Source route must preserve exact path and anchor encoding',
  );
  requireSourceLink(
    baseUrl.startsWith('/') || /^https?:\/\//u.test(baseUrl),
    'Source base must be a root-relative or HTTP(S) URL',
  );
  requireSourceLink(!baseUrl.startsWith('//'), 'Protocol-relative source bases are not supported');
  let base: URL;
  try {
    base = new URL(baseUrl, 'https://atlas.invalid');
  } catch {
    throw new CourseSourceLinkError('Invalid source base URL');
  }
  requireSourceLink(
    ['http:', 'https:'].includes(base.protocol) &&
      !base.username &&
      !base.password &&
      !base.search &&
      !base.hash,
    'Invalid source base URL',
  );
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const result = new URL(route, base);
  return baseUrl.startsWith('/') ? `${result.pathname}${result.hash}` : result.href;
}
export const COURSE_SOURCE_PREFIX = '/api/course/sources/';

type CourseSource =
  | {kind: 'pdf'; page?: number}
  | {kind: 'figure'; index: number}
  | {kind: 'capture'};

export function courseSourceUrl(bindingId: string, source: CourseSource): string {
  const base = `${COURSE_SOURCE_PREFIX}${encodeCourseText(bindingId)}/${source.kind}`;
  if (source.kind === 'figure') {
    requireSourceLink(
      Number.isSafeInteger(source.index) && source.index >= 0,
      'Invalid figure index',
    );
    return `${base}/${source.index}`;
  }
  if (source.kind === 'pdf' && source.page !== undefined) {
    requireSourceLink(Number.isSafeInteger(source.page) && source.page > 0, 'Invalid PDF page');
    return `${base}#page=${source.page}`;
  }
  return base;
}

export function courseSourceRequestKey(pathname: string): string | null {
  if (!pathname.startsWith(COURSE_SOURCE_PREFIX)) return null;
  const match = /^([^/]+)\/(pdf|capture|figure\/(0|[1-9]\d*))$/u.exec(
    pathname.slice(COURSE_SOURCE_PREFIX.length),
  );
  if (!match) return null;
  let id: string;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (
    hasControlCharacters(id) ||
    id.includes('\\') ||
    id.split('/').some((part) => part === '.' || part === '..')
  )
    return null;
  if (match[2] === 'pdf' || match[2] === 'capture') {
    return courseSourceUrl(id, {kind: match[2]});
  }
  const index = Number(match[3]);
  return Number.isSafeInteger(index) ? courseSourceUrl(id, {kind: 'figure', index}) : null;
}

export function sourcePdfLabel(path: string, page: number): string {
  const filename = path
    .split('/')
    .pop()!
    .replace(/\.pdf$/i, '');
  return `${filename} · fizična str. ${page}`;
}
