import type {Atlas} from './anatomy';
import {CAMERA_VIEWS, type View} from './camera-views.ts';
import type {CourseOverlay} from './course';
import {atlasRegion, regionForElements} from './atlas-regions.ts';
import {encodeCourseText, hasControlCharacters} from './course.ts';
import {
  regionElements,
  partSide,
  hasSourceSideConflict,
  isStudyLayer,
  isStudySide,
  type StudyFilters,
  type StudySide,
  type StudyLayer,
} from './study-region.ts';

export interface AtlasLink extends StudyFilters {
  mode: 'course' | 'region' | 'explorer';
  regionId?: string;
  courseId?: string;
  selectionId?: string;
  structureId?: string;
  meshId?: string;
  objectiveId?: string;
  context?: boolean;
  view?: View;
  isolate?: boolean;
}
export interface ResolvedAtlasLink extends AtlasLink {
  elements: string[];
  scopeElements?: string[];
  contextElements?: string[];
}
export class AtlasLinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AtlasLinkError';
  }
}
function requireLink(condition: unknown, message: string): asserts condition {
  if (!condition) throw new AtlasLinkError(message);
}
function nonempty(value: string, label: string): string {
  requireLink(value.trim().length > 0 && !hasControlCharacters(value), `${label}: invalid value`);
  return value;
}
const VIEWS = Object.keys(CAMERA_VIEWS);
function validateLink(link: AtlasLink): void {
  requireLink(['course', 'region', 'explorer'].includes(link.mode), 'Unknown atlas view');
  for (const field of [
    'courseId',
    'regionId',
    'selectionId',
    'structureId',
    'meshId',
    'objectiveId',
  ] as const)
    if (link[field] !== undefined) nonempty(link[field], field);
  if (link.mode === 'course')
    requireLink(
      !!link.courseId && !link.regionId,
      'A course link requires courseId and no public region',
    );
  else if (link.mode === 'region')
    requireLink(
      !!link.regionId && !link.courseId && !link.selectionId && !link.objectiveId && !link.context,
      'A region link requires regionId and no course targets',
    );
  else
    requireLink(
      !link.regionId &&
        !link.courseId &&
        !link.selectionId &&
        !link.objectiveId &&
        !link.context &&
        !link.side &&
        !link.layer,
      'Explorer links cannot contain course targets',
    );
  if (link.objectiveId)
    requireLink(
      !link.selectionId && !link.structureId && !link.meshId,
      'An unmapped objective cannot also select a structure',
    );
  requireLink(
    !link.context || !!link.objectiveId,
    'Context is only available for an unmapped objective',
  );
  requireLink(link.context === undefined || typeof link.context === 'boolean', 'Invalid context');
  requireLink(
    link.isolate === undefined || typeof link.isolate === 'boolean',
    'Invalid isolate mode',
  );
  requireLink(link.view === undefined || VIEWS.includes(link.view), 'Invalid camera view');
  requireLink(link.side === undefined || isStudySide(link.side), 'Invalid regional side');
  requireLink(link.layer === undefined || isStudyLayer(link.layer), 'Invalid regional layer');
}

export function parseAtlasLink(hash: string): AtlasLink | null {
  const value = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!value) return null;
  requireLink(value.length <= 4096, 'Atlas link is too long');
  try {
    decodeURIComponent(value);
  } catch {
    throw new AtlasLinkError('Atlas link has invalid encoding');
  }
  const parameters = new URLSearchParams(value);
  const allowed = new Set([
    'course',
    'region',
    'explorer',
    'selection',
    'structure',
    'mesh',
    'objective',
    'context',
    'view',
    'isolate',
    'side',
    'layer',
  ]);
  for (const [key, entry] of parameters) {
    requireLink(allowed.has(key), `Unknown atlas link field ${key}`);
    requireLink(parameters.getAll(key).length === 1, `Duplicate atlas link field ${key}`);
    nonempty(entry, key);
  }
  requireLink(
    ['course', 'region', 'explorer'].filter((key) => parameters.has(key)).length === 1,
    'A link requires exactly one course, region or explorer mode',
  );
  if (parameters.has('explorer'))
    requireLink(parameters.get('explorer') === '1', 'Invalid explorer mode');
  if (parameters.has('context'))
    requireLink(parameters.get('context') === '1', 'Invalid context mode');
  if (parameters.has('isolate'))
    requireLink(['0', '1'].includes(parameters.get('isolate')!), 'Invalid isolate mode');
  const link: AtlasLink = {
    mode: parameters.has('course') ? 'course' : parameters.has('region') ? 'region' : 'explorer',
  };
  for (const [parameter, field] of [
    ['course', 'courseId'],
    ['region', 'regionId'],
    ['selection', 'selectionId'],
    ['structure', 'structureId'],
    ['mesh', 'meshId'],
    ['objective', 'objectiveId'],
  ] as const) {
    if (parameters.has(parameter)) link[field] = parameters.get(parameter)!;
  }
  if (parameters.has('side')) link.side = parameters.get('side') as StudySide;
  if (parameters.has('layer')) link.layer = parameters.get('layer') as StudyLayer;
  if (parameters.has('context')) link.context = true;
  if (parameters.has('view')) link.view = parameters.get('view') as View;
  if (parameters.has('isolate')) link.isolate = parameters.get('isolate') === '1';
  validateLink(link);
  return link;
}
export function serializeAtlasLink(link: AtlasLink): string {
  validateLink(link);
  const parameters: [string, string][] = [
    link.mode === 'course'
      ? ['course', link.courseId!]
      : link.mode === 'region'
        ? ['region', link.regionId!]
        : ['explorer', '1'],
  ];
  for (const [field, parameter] of [
    ['selectionId', 'selection'],
    ['structureId', 'structure'],
    ['meshId', 'mesh'],
    ['objectiveId', 'objective'],
  ] as const)
    if (link[field]) parameters.push([parameter, link[field]!]);
  if (link.side) parameters.push(['side', link.side]);
  if (link.layer) parameters.push(['layer', link.layer]);
  if (link.context) parameters.push(['context', '1']);
  if (link.view) parameters.push(['view', link.view]);
  if (link.isolate !== undefined) parameters.push(['isolate', link.isolate ? '1' : '0']);
  return `#${parameters.map(([key, value]) => `${key}=${encodeCourseText(value)}`).join('&')}`;
}
export function resolveAtlasLink(
  link: AtlasLink,
  atlas: Atlas,
  course: CourseOverlay | null,
): ResolvedAtlasLink {
  validateLink(link);
  let elements: string[] = [];
  const part = link.meshId ? atlas.parts.find((item) => item.id === link.meshId) : undefined;
  const concept = link.structureId
    ? atlas.concepts.find((item) => item.id === link.structureId)
    : undefined;
  if (link.meshId) requireLink(part, `Unknown atlas mesh ${link.meshId}`);
  if (link.structureId) requireLink(concept, `Unknown atlas structure ${link.structureId}`);
  if (part && concept)
    requireLink(
      concept.elements.includes(part.id),
      'This mesh does not belong to the linked structure',
    );
  let selection = link.selectionId
    ? course?.selections.find((item) => item.id === link.selectionId)
    : undefined;
  let scopeElements: string[] | undefined;
  let side = link.side,
    layer = link.layer;
  if (link.mode === 'course') {
    requireLink(
      course && link.courseId === course.courseId,
      'This course is not available in this deployment',
    );
    if (link.selectionId) requireLink(selection, `Unknown course selection ${link.selectionId}`);
    if (link.objectiveId) {
      const objective = course.unmappedObjectives.find((item) => item.id === link.objectiveId);
      requireLink(objective, `Unknown course objective ${link.objectiveId}`);
      const context = course.selections.find((item) => item.id === objective.contextSelectionId);
      requireLink(context, 'The objective has no valid context selection');
      const contextIds = context.region
        ? regionElements(
            atlas,
            context.region.elements,
            side ?? context.region.defaultSide,
            layer ?? context.region.defaultLayer,
          )
        : context.elements;
      return {
        ...link,
        elements: [],
        scopeElements: [],
        ...(link.context ? {contextElements: [...contextIds]} : {}),
      };
    }
    if (!selection && !concept && !part) {
      selection = course.selections[0];
      requireLink(selection, 'This course has no available selections');
    }
    if (!selection && (concept || part)) {
      const term = course.concepts.find((item) =>
        concept ? item.id === concept.id : item.elements.includes(part!.id),
      );
      requireLink(term, 'This structure is outside the prepared course overlay');
      selection = course.selections.find((item) => item.conceptIds.includes(term.id));
    }
    if (selection) {
      const region = selection.region;
      const allowed = region?.elements ?? selection.elements;
      if (concept && !part)
        requireLink(
          concept.elements.every((id) => allowed.includes(id)),
          'This structure does not belong to the linked selection',
        );
      if (part)
        requireLink(allowed.includes(part.id), 'This mesh does not belong to the linked selection');
      const targetIds = part ? [part.id] : (concept?.elements ?? []);
      const conflictingSide = !!region && hasSourceSideConflict(targetIds);
      requireLink(
        !conflictingSide || side === undefined || side === 'both',
        'The source side label conflicts with the mesh position; choose both sides to view this structure.',
      );
      side =
        side ??
        (conflictingSide ? 'both' : singleTargetSide(atlas, targetIds)) ??
        region?.defaultSide;
      layer = layer ?? region?.defaultLayer;
      scopeElements = region
        ? regionElements(atlas, allowed, side ?? 'both', layer ?? 'all')
        : [...allowed];
      if (
        (part && !scopeElements.includes(part.id)) ||
        (concept && !concept.elements.some((id) => scopeElements!.includes(id)))
      ) {
        requireLink(link.layer === undefined, 'The target is outside the selected layer or side');
        layer = 'all';
        scopeElements = region
          ? regionElements(atlas, allowed, side ?? 'both', layer)
          : [...allowed];
      }
      requireLink(scopeElements.length > 0, 'This regional view has no available meshes');
      if (part)
        requireLink(scopeElements.includes(part.id), 'This mesh is outside the selected side');
      if (concept)
        requireLink(
          concept.elements.some((id) => scopeElements!.includes(id)),
          'This structure is outside the selected side',
        );
      elements = [...selection.elements];
    }
  }
  if (link.mode === 'region') {
    const region = atlasRegion(atlas, link.regionId);
    requireLink(region, `Unknown atlas region ${link.regionId}`);
    const targetIds = part ? [part.id] : (concept?.elements ?? []);
    requireLink(
      targetIds.every((id) => region.elements.includes(id)),
      'This structure does not belong to the linked region',
    );
    const conflict = hasSourceSideConflict(targetIds);
    requireLink(
      !conflict || side === undefined || side === 'both',
      'The source side label conflicts with the mesh position; choose both sides to view this structure.',
    );
    side = side ?? (conflict ? 'both' : singleTargetSide(atlas, targetIds)) ?? 'both';
    const defaultLayer = regionElements(atlas, region.elements, side, 'bones').length
      ? 'bones'
      : 'all';
    layer = layer ?? defaultLayer;
    scopeElements = regionElements(atlas, region.elements, side, layer);
    if (targetIds.length && !targetIds.some((id) => scopeElements!.includes(id))) {
      requireLink(link.layer === undefined, 'The target is outside the selected layer or side');
      layer = 'all';
      scopeElements = regionElements(atlas, region.elements, side, layer);
    }
    requireLink(scopeElements.length > 0, 'This regional view has no available meshes');
    if (part)
      requireLink(scopeElements.includes(part.id), 'This mesh is outside the selected side');
    if (concept)
      requireLink(
        concept.elements.some((id) => scopeElements!.includes(id)),
        'This structure is outside the selected side',
      );
  }
  if (concept) elements = [...concept.elements];
  if (part) elements = [part.id];
  if (scopeElements && (concept || part))
    elements = elements.filter((id) => scopeElements!.includes(id));
  return {
    ...link,
    ...(selection && link.mode === 'course' ? {selectionId: selection.id} : {}),
    ...(side ? {side} : {}),
    ...(layer ? {layer} : {}),
    elements,
    ...(scopeElements ? {scopeElements} : {}),
  };
}

export type AtlasRoute =
  | {status: 'chooser'}
  | {status: 'pending'}
  | {status: 'scene'; resolved: ResolvedAtlasLink};

export function resolveAtlasRoute(
  hash: string,
  atlas: Atlas | null,
  course: CourseOverlay | null,
  courseLoading: boolean,
): AtlasRoute {
  const request = parseAtlasLink(hash);
  if (!request) return {status: 'chooser'};
  if (!atlas || (request.mode === 'course' && courseLoading)) return {status: 'pending'};
  return {status: 'scene', resolved: resolveAtlasLink(request, atlas, course)};
}

type PickerTarget = Pick<AtlasLink, 'structureId' | 'meshId'>;

function singleTargetSide(atlas: Atlas, ids: readonly string[]): 'left' | 'right' | undefined {
  if (ids.length === 0) return undefined;
  const wanted = new Set(ids);
  const sides = new Set(
    atlas.parts
      .filter((part) => wanted.has(part.id))
      .map(partSide)
      .filter((side) => side !== null),
  );
  return sides.size === 1 ? sides.values().next().value : undefined;
}

function pickerFilters(
  atlas: Atlas,
  scope: string[],
  ids: string[],
  {side, layer}: StudyFilters,
  defaultLayer: StudyLayer,
): StudyFilters {
  const includesTarget = (side: StudySide, layer: StudyLayer) =>
    regionElements(atlas, scope, side, layer).some((id) => ids.includes(id));
  if (hasSourceSideConflict(ids)) side = 'both';
  if (!includesTarget(side ?? 'both', 'all')) side = singleTargetSide(atlas, ids) ?? 'both';
  if (!includesTarget(side ?? 'both', layer ?? defaultLayer)) {
    layer = includesTarget(side ?? 'both', 'muscles') ? 'muscles' : 'all';
  }
  return {side, layer};
}

function pickerElementIds(atlas: Atlas, target: PickerTarget): string[] {
  const concept = target.structureId
    ? atlas.concepts.find((item) => item.id === target.structureId)
    : undefined;
  if (target.structureId) requireLink(concept, `Unknown atlas structure ${target.structureId}`);
  if (target.meshId && concept)
    requireLink(
      concept.elements.includes(target.meshId),
      'This mesh does not belong to the linked structure',
    );
  const ids = target.meshId ? [target.meshId] : (concept?.elements ?? []);
  const missing = new Set(ids);
  for (const part of atlas.parts) {
    if (missing.delete(part.id) && missing.size === 0) return ids;
  }
  throw new AtlasLinkError('Unknown atlas target');
}

function courseTargetLink(
  atlas: Atlas,
  course: CourseOverlay,
  target: PickerTarget,
  ids: string[],
  current: AtlasLink,
): AtlasLink | null {
  const contains = (selection: CourseOverlay['selections'][number]) =>
    ids.every((id) => (selection.region?.elements ?? selection.elements).includes(id));
  const previous = course.selections.find((selection) => selection.id === current.selectionId);
  const selection = previous && contains(previous) ? previous : course.selections.find(contains);
  if (!selection) return null;
  const region = selection.region;
  const filters =
    selection === previous
      ? {side: current.side, layer: current.layer}
      : {side: region?.defaultSide, layer: region?.defaultLayer};
  return {
    mode: 'course',
    courseId: course.courseId,
    selectionId: selection.id,
    ...target,
    ...(region ? pickerFilters(atlas, region.elements, ids, filters, 'all') : filters),
    isolate: false,
  };
}

export function pickerTargetLink(
  atlas: Atlas,
  target: PickerTarget,
  current?: AtlasLink,
  course?: CourseOverlay | null,
): AtlasLink {
  const ids = pickerElementIds(atlas, target);
  if (current?.mode === 'course' && course) {
    const link = courseTargetLink(atlas, course, target, ids, current);
    if (link) return link;
  }
  if (current?.mode === 'explorer') return {mode: 'explorer', ...target, isolate: false};
  const preferred = current?.mode === 'region' ? current.regionId : undefined;
  const region = regionForElements(atlas, ids, preferred);
  requireLink(
    region,
    'This structure spans multiple regions. Choose a member structure or open Full Body Explorer.',
  );
  const filters = preferred === region.id ? (current ?? {}) : {};
  return {
    mode: 'region',
    regionId: region.id,
    ...target,
    ...pickerFilters(atlas, region.elements, ids, filters, 'bones'),
    isolate: false,
  };
}
