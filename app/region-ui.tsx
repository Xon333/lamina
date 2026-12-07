import {useEffect, useRef, useState, type ComponentProps, type ReactNode} from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Layers,
  ScanLine,
  Search,
} from 'lucide-react';
import {AtlasBrand, CreditsButton, ThemeToggle} from './studio-identity';
import './chooser.css';
import {Button} from '@/components/ui/button';
import type {AtlasRegion, Part} from './anatomy';
import type {CourseOverlay} from './course';
import type {CourseStatus} from './course-client';
import {serializeAtlasLink, type AtlasLink} from './course-navigation';
import {matchesSearch} from './search';
import {SYSTEMS} from './anatomy';

const MAIN_REGIONS = ['head', 'neck', 'thorax', 'abdomen', 'pelvis', 'back'];
const UPPER_REGIONS = ['shoulder', 'arm', 'forearm', 'hand'];
const LOWER_REGIONS = ['thigh', 'leg', 'foot'];
const UPPER_DETAILS = ['elbow', 'wrist', 'upper-limb'];
const LOWER_DETAILS = ['hip', 'knee', 'ankle', 'lower-limb'];
const regionLink = (regionId: string): AtlasLink => ({mode: 'region', regionId, side: 'both'});
const inOrder = (regions: AtlasRegion[], ids: string[]) =>
  ids.flatMap((id) => regions.filter((region) => region.id === id));
const RIB_STUDY = {
  ...regionLink('thorax'),
  structureId: 'FMA8012',
  meshId: 'FJ3229',
  layer: 'bones',
  view: 'front',
} satisfies AtlasLink;

type Navigate = (link: AtlasLink) => void;

function ChooserLink({
  link,
  onNavigate,
  ...props
}: Omit<ComponentProps<'a'>, 'href' | 'onClick'> & {link: AtlasLink; onNavigate: Navigate}) {
  return (
    <a
      {...props}
      href={serializeAtlasLink(link)}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
          return;
        event.preventDefault();
        onNavigate(link);
      }}
    />
  );
}

function RegionLinks({
  regions,
  label,
  main,
  onNavigate,
}: {
  regions: AtlasRegion[];
  label: string;
  main?: boolean;
  onNavigate: Navigate;
}) {
  return (
    <nav className={main ? 'index-links region-grid' : 'index-links'} aria-label={label}>
      {regions.map((region) => (
        <ChooserLink key={region.id} link={regionLink(region.id)} onNavigate={onNavigate}>
          {region.label}
          <ChevronRight size={15} aria-hidden="true" />
        </ChooserLink>
      ))}
    </nav>
  );
}

function LimbDetails({
  label,
  regions,
  onNavigate,
}: {
  label: string;
  regions: AtlasRegion[];
  onNavigate: Navigate;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const doc = details.ownerDocument;
    const closeOutside = (event: PointerEvent) => {
      if (details.open && !event.composedPath().includes(details)) details.open = false;
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !details.open) return;
      const restoreFocus = details.contains(doc.activeElement);
      details.open = false;
      if (restoreFocus) {
        event.preventDefault();
        details.querySelector('summary')?.focus();
      }
    };
    doc.addEventListener('pointerdown', closeOutside, true);
    doc.addEventListener('keydown', closeOnEscape);
    return () => {
      doc.removeEventListener('pointerdown', closeOutside, true);
      doc.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  return (
    <details
      ref={ref}
      onBlur={({currentTarget, relatedTarget}) => {
        // A pointer press inside can blur the summary without moving focus to another element.
        if (relatedTarget && !currentTarget.contains(relatedTarget)) currentTarget.open = false;
      }}
    >
      <summary>
        Joints &amp; whole limb <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <RegionLinks label={label} regions={regions} onNavigate={onNavigate} />
    </details>
  );
}

export function RegionChooser({
  regions,
  course,
  loading,
  error,
  pending,
  courseStatus,
  onNavigate,
  studySet,
  routeNotice,
}: {
  regions: AtlasRegion[];
  course: CourseOverlay | null;
  loading: boolean;
  error: string;
  pending: boolean;
  courseStatus: CourseStatus;
  onNavigate: Navigate;
  studySet?: ReactNode;
  routeNotice?: ReactNode;
}) {
  const hasThoraxPlate = regions.some(
    (region) => region.id === 'thorax' && region.elements.includes(RIB_STUDY.meshId),
  );
  const surface = regions.find((region) => region.id === 'body-surface');
  return (
    <main className="region-home" data-mode="chooser">
      <header className="chooser-header">
        <AtlasBrand />
        <div className="chooser-header-actions">
          {studySet}
          <ThemeToggle />
        </div>
      </header>
      <div className="chooser-body">
        <div className="chooser-heading">
          <h1>Choose a region</h1>
          <p>Open a region to study its structures together in 3D.</p>
        </div>
        {error && (
          <div className="chooser-notice" role="alert">
            <strong>This view could not be opened.</strong>
            <span>{error}</span>
          </div>
        )}
        {pending && (
          <p className="chooser-status" role="status">
            Resolving this view…
          </p>
        )}
        {routeNotice}
        {loading ? (
          <p className="chooser-status" role="status">
            Loading anatomy catalogue…
          </p>
        ) : (
          <div className="anatomy-index">
            {hasThoraxPlate && (
              <ChooserLink className="thorax-plate" link={RIB_STUDY} onNavigate={onNavigate}>
                <span className="plate-image">
                  <img src="/thorax-plate.webp" width="780" height="742" alt="" />
                </span>
                <span className="plate-caption">
                  <span className="plate-description">
                    <i aria-hidden="true" />
                    Left second rib
                  </span>
                  <span className="plate-action">
                    Study the thorax <ArrowRight size={21} aria-hidden="true" />
                  </span>
                </span>
              </ChooserLink>
            )}
            <div className="chooser-regions">
              <section className="trunk-index">
                <h2>Head and trunk</h2>
                <RegionLinks
                  main
                  label="Head and trunk"
                  regions={inOrder(regions, MAIN_REGIONS)}
                  onNavigate={onNavigate}
                />
              </section>
              <div className="limb-index">
                {[
                  {label: 'Upper limb', base: UPPER_REGIONS, extra: UPPER_DETAILS},
                  {label: 'Lower limb', base: LOWER_REGIONS, extra: LOWER_DETAILS},
                ].map((group) => (
                  <section key={group.label}>
                    <h2>{group.label}</h2>
                    <RegionLinks
                      label={group.label}
                      regions={inOrder(regions, group.base)}
                      onNavigate={onNavigate}
                    />
                    <LimbDetails
                      label={`${group.label} joints and whole limb`}
                      regions={inOrder(regions, group.extra)}
                      onNavigate={onNavigate}
                    />
                  </section>
                ))}
              </div>
            </div>
          </div>
        )}
        {course && (
          <section className="chooser-course" lang="sl">
            <h2>
              <BookOpen size={19} aria-hidden="true" /> UNI · Fizioterapija
            </h2>
            <nav className="index-links" aria-label="Študijski izbori">
              {course.selections.map((selection) => (
                <ChooserLink
                  key={selection.id}
                  link={{mode: 'course', courseId: course.courseId, selectionId: selection.id}}
                  onNavigate={onNavigate}
                >
                  {selection.region?.label ?? selection.label}
                  <ChevronRight size={15} aria-hidden="true" />
                </ChooserLink>
              ))}
            </nav>
          </section>
        )}
        {courseStatus === 'error' && (
          <p className="chooser-status" lang="sl" role="status">
            UNI gradiva ni bilo mogoče preveriti.{' '}
            <button onClick={() => location.reload()}>Ponovno naloži</button>
          </p>
        )}
        {!loading && (
          <section className="reference-views" aria-label="Whole-body views">
            {surface && (
              <div className="reference-view">
                <ScanLine size={21} aria-hidden="true" />
                <div>
                  <ChooserLink link={regionLink(surface.id)} onNavigate={onNavigate}>
                    {surface.label}
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </ChooserLink>
                  <p>Skin and external features.</p>
                </div>
              </div>
            )}
            <div className="reference-view">
              <Layers size={21} aria-hidden="true" />
              <div>
                <ChooserLink
                  link={{mode: 'explorer'}}
                  onNavigate={onNavigate}
                  aria-describedby="explorer-scope"
                >
                  Full Body Explorer
                  <ArrowUpRight size={15} aria-hidden="true" />
                </ChooserLink>
                <p id="explorer-scope">Loads all regions and systems.</p>
              </div>
            </div>
          </section>
        )}
      </div>
      <footer className="chooser-footer">
        <span>
          BodyParts3D / DBCLS <span className="footer-separator">·</span> CC BY 4.0
        </span>
        <CreditsButton />
      </footer>
    </main>
  );
}

export function RegionPanel({
  regions,
  activeId,
  onNavigate,
}: {
  regions: AtlasRegion[];
  activeId?: string;
  onNavigate: (link: AtlasLink) => void;
}) {
  const rows = (ids: string[], pinned = false) => (
    <nav className={pinned ? 'course-selection-list active-region' : 'course-selection-list'}>
      {inOrder(regions, ids).map((region) => (
        <Button
          key={region.id}
          variant="ghost"
          aria-pressed={activeId === region.id}
          onClick={() => onNavigate(regionLink(region.id))}
        >
          <span>{region.label}</span>
          <ChevronRight size={14} />
        </Button>
      ))}
    </nav>
  );
  return (
    <section className="region-panel" aria-label="Regions">
      <h2 className="pane-title">Browse regions</h2>
      {activeId && rows([activeId], true)}
      {rows(MAIN_REGIONS.filter((id) => id !== activeId))}
      {[
        {label: 'Upper limb', ids: [...UPPER_REGIONS, ...UPPER_DETAILS]},
        {label: 'Lower limb', ids: [...LOWER_REGIONS, ...LOWER_DETAILS]},
      ].map((group) => (
        <details key={group.label}>
          <summary>{group.label}</summary>
          {rows(group.ids.filter((id) => id !== activeId))}
        </details>
      ))}
      {rows(
        regions
          .map((region) => region.id)
          .filter(
            (id) =>
              id !== activeId &&
              ![
                ...MAIN_REGIONS,
                ...UPPER_REGIONS,
                ...LOWER_REGIONS,
                ...UPPER_DETAILS,
                ...LOWER_DETAILS,
              ].includes(id),
          ),
      )}
    </section>
  );
}

export function RegionInspector({
  parts,
  scope,
  selectedIds,
  onPart,
}: {
  parts: Map<string, Part>;
  scope: string[];
  selectedIds: string[];
  onPart: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const selected = new Set(selectedIds);
  const rows = scope
    .map((id) => parts.get(id))
    .filter(
      (part): part is Part => !!part && matchesSearch(query, [part.name, part.id, part.conceptId]),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'en', {numeric: true}));
  return (
    <section className="region-detail" aria-label="Regional structure list">
      <div className="pane-heading">
        <h2 className="pane-title">Structures</h2>
        <span>{scope.length}</span>
      </div>
      <label className="pane-filter">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          aria-label="Filter structures in this view"
          placeholder="Filter this view…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {rows.length === 0 && (
        <p className="empty-list" role="status">
          No structures match this filter.
        </p>
      )}
      <ol className="course-terms" aria-label="Structures in region">
        {rows.map((part) => (
          <li key={part.id}>
            <button
              type="button"
              data-mesh={part.id}
              aria-pressed={selected.has(part.id)}
              onClick={() => onPart(part.id)}
            >
              <span
                className="system-dot"
                style={{background: SYSTEMS.find((system) => system.id === part.system)?.color}}
              />
              <span className="course-term-name">{part.name}</span>
              <ChevronRight size={14} />
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
