import {flushSync} from 'react-dom';
import {registerAtlasTools} from './agent-tools';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Activity,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Layers3,
  List,
  Map as MapIcon,
  Search,
  X,
} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Switch} from '@/components/ui/switch';
import {AtlasBrand, CreditsButton, ThemeToggle} from './studio-identity';
import {CameraControls} from './camera-controls';
import {StructureStudyCard, StudySetButton} from './structure-study';
import {atlasRegions} from './atlas-regions';
import {RegionChooser, RegionPanel, RegionInspector} from './region-ui';
import {RegionControls} from './region-controls';
import {defaultStudyView, type View} from './camera-views';
import {SYSTEMS, type Concept, type SystemId} from './anatomy';
import {
  DEFAULT_HIGHLIGHT,
  DEFAULT_VISIBLE,
  HIGHLIGHTS,
  HIGHLIGHT_STORAGE_KEY,
  readHighlight,
  sceneVisibility,
  type SceneState,
} from './scene-state';
import {useCatalogue} from './catalogue-client';
import {usePrivateCourse} from './course-client';
import {matchesSearch, normalizeSearchText, searchRank} from './search';
import {CourseInspector, CoursePanel, SourceLinks} from './course-ui';
import {CopySceneLink} from './copy-scene-link';
import {
  resolveAtlasRoute,
  resolveAtlasLink,
  serializeAtlasLink,
  pickerTargetLink,
  type AtlasLink,
  type ResolvedAtlasLink,
} from './course-navigation';
import type {CourseConcept, CourseSelection, UnmappedObjective} from './course';
import type {StudyFilters} from './study-region';
const AnatomyScene = lazy(() => import('./scene'));
const AnatomySearch = lazy(() => import('./anatomy-search'));
type WorkspacePanel = 'browse' | 'regions' | 'search' | 'study';
const workspaceText = {
  en: {
    regions: 'Regions',
    structures: 'Structures',
    search: 'Search',
    searchHint: 'Search anatomy (/)',
    card: 'Card',
    studyCard: 'Study card',
    expand: 'Expand tools',
    collapse: 'Collapse tools',
    tools: 'Study tools',
    controls: 'Atlas controls',
  },
  sl: {
    regions: 'Predeli',
    structures: 'Strukture',
    search: 'Poišči',
    searchHint: 'Poišči (/)',
    card: 'Kartica',
    studyCard: 'Študijska kartica',
    expand: 'Razširi orodja',
    collapse: 'Skrči orodja',
    tools: 'Študijska orodja',
    controls: 'Orodja',
  },
};
const initial: SceneState = {
  explode: 0,
  visible: DEFAULT_VISIBLE,
  selected: [],
  isolate: false,
  view: 'three-quarter',
  rotate: false,
  reset: 0,
};
export default function Home() {
  const pane = useRef<HTMLDivElement>(null);
  const focusStudy = useRef(false);
  const catalogueState = useCatalogue();
  const catalogue = catalogueState.status === 'ready' ? catalogueState.snapshot : null;
  const atlas = catalogue?.atlas ?? null;
  const [state, setState] = useState(() => {
      try {
        return {...initial, highlight: readHighlight(localStorage.getItem(HIGHLIGHT_STORAGE_KEY))};
      } catch {
        return initial;
      }
    }),
    [progress, setProgress] = useState(0),
    [error, setError] = useState(''),
    [panel, setPanel] = useState<WorkspacePanel>('browse'),
    [folded, setFolded] = useState(false),
    [query, setQuery] = useState(''),
    [chosen, setChosen] = useState<Concept | null>(null);
  const [activeLink, setActiveLink] = useState<AtlasLink>({mode: 'explorer'}),
    [linkError, setLinkError] = useState('');
  const [sceneReady, setSceneReady] = useState(false),
    [routeLoading, setRouteLoading] = useState(false),
    [selectionError, setSelectionError] = useState('');
  const [explorerTarget, setExplorerTarget] = useState<AtlasLink | null>(null);
  const currentLink = useRef<AtlasLink>({mode: 'explorer'}),
    appliedHash = useRef<string | null>(null),
    sceneState = useRef(state);
  sceneState.current = state;
  const privateCourse = usePrivateCourse(catalogue),
    runtime = privateCourse.status === 'ready' ? privateCourse.runtime : null,
    course = runtime?.course ?? null,
    courseMode = sceneReady && activeLink.mode === 'course' && !!course;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if (e.key === 'Escape') setPanel('browse');
      if (
        e.key === '/' &&
        sceneReady &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        e.preventDefault();
        setPanel('search');
        setFolded(false);
        document.querySelector<HTMLInputElement>('.search-panel input')?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sceneReady]);
  const regions = useMemo(() => (atlas ? atlasRegions(atlas) : []), [atlas]);
  const publicRegion =
    activeLink.mode === 'region'
      ? regions.find((region) => region.id === activeLink.regionId)
      : undefined;
  const regional = courseMode || !!publicRegion;
  const parts = useMemo(() => new Map(atlas?.parts.map((p) => [p.id, p])), [atlas]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        SYSTEMS.map((s) => [s.id, atlas?.parts.filter((p) => p.system === s.id).length ?? 0]),
      ),
    [atlas],
  );
  const activeSystems = SYSTEMS.filter((s) => counts[s.id] > 0);
  const selectedParts = state.selected.map((id) => parts.get(id)).filter((p) => !!p),
    hasTarget = !!(activeLink.structureId || activeLink.meshId) && selectedParts.length > 0;
  const visibleCount = useMemo(
    () => atlas?.parts.filter(sceneVisibility(state).includes).length ?? 0,
    [atlas, state],
  );
  const courseTerms = useMemo(
    () => new Map((courseMode ? course?.concepts : [])?.map((term) => [term.id, term])),
    [course, courseMode],
  );
  const courseTerm =
    activeLink.mode === 'course'
      ? activeLink.structureId
        ? courseTerms.get(activeLink.structureId)
        : activeLink.meshId
          ? course?.concepts.find((term) => term.elements.includes(activeLink.meshId!))
          : undefined
      : undefined;
  const courseSelection =
    course?.selections.find((selection) => selection.id === activeLink.selectionId) ??
    (courseTerm
      ? course?.selections.find((selection) => selection.conceptIds.includes(courseTerm.id))
      : undefined);
  const elbowPilot =
    publicRegion?.id === 'elbow' ||
    (courseMode && !activeLink.objectiveId && courseSelection?.conceptIds.includes('FMA37667'));
  const labelConcepts = useMemo(() => {
    if (!elbowPilot || !atlas) return undefined;
    const labels = new Map<string, string>();
    for (const id of ['FMA37667', 'FMA13303', 'FMA23466']) {
      const concept = atlas.concepts.find((item) => item.id === id);
      for (const mesh of concept?.elements ?? []) labels.set(mesh, id);
    }
    return labels;
  }, [elbowPilot, atlas]);
  const objective = course?.unmappedObjectives.find((item) => item.id === activeLink.objectiveId);
  const results = useMemo(() => {
    if (!atlas) return [];
    const queryText = normalizeSearchText(query),
      scope = new Set(
        publicRegion?.elements ??
          courseSelection?.region?.elements ??
          courseSelection?.elements ??
          [],
      );
    const inRegion = (c: Concept) =>
      c.elements.length > 0 && c.elements.every((id) => scope.has(id));
    const shown = new Set(state.scope ?? []),
      inView = (c: Concept) => c.elements.some((id) => shown.has(id));
    if (!queryText && !regional)
      return [
        'heart',
        'brain',
        'liver',
        'stomach',
        'spleen',
        'pancreas',
        'urinary bladder',
        'trachea',
      ]
        .map((name) => atlas.concepts.find((c) => c.name.toLowerCase() === name))
        .filter((x): x is Concept => !!x);
    return atlas.concepts
      .filter((c) => {
        if (!queryText) return inRegion(c);
        const alias = courseTerms.get(c.id);
        return matchesSearch(queryText, [alias?.labels.sl, alias?.labels.la, c.name, c.id]);
      })
      .sort(
        (a, b) =>
          Number(regional && inRegion(b)) - Number(regional && inRegion(a)) ||
          Number(regional && inView(b)) - Number(regional && inView(a)) ||
          Number(courseMode && courseTerms.has(b.id)) -
            Number(courseMode && courseTerms.has(a.id)) ||
          searchRank(queryText, [
            courseTerms.get(a.id)?.labels.sl,
            courseTerms.get(a.id)?.labels.la,
            a.name,
            a.id,
          ]) -
            searchRank(queryText, [
              courseTerms.get(b.id)?.labels.sl,
              courseTerms.get(b.id)?.labels.la,
              b.name,
              b.id,
            ]) ||
          a.name.length - b.name.length,
      )
      .slice(0, 80);
  }, [atlas, query, courseMode, regional, publicRegion, courseSelection, courseTerms, state.scope]);
  const invalidateLink = useCallback((message: string) => {
    const neutral: AtlasLink = {mode: 'explorer'};
    currentLink.current = neutral;
    setActiveLink(neutral);
    setSceneReady(false);
    setRouteLoading(false);
    setLinkError(message);
    setChosen(null);
    setPanel('browse');
    setState((s) => ({...initial, highlight: s.highlight, reset: s.reset + 1}));
  }, []);
  const applyResolvedLink = useCallback(
    (resolved: ResolvedAtlasLink, preserveCurrentView = false): AtlasLink => {
      const {elements, scopeElements, contextElements, ...next} = resolved;
      const before = currentLink.current;
      const sameRegion =
        before.mode === next.mode &&
        ((next.mode === 'course' &&
          before.selectionId === next.selectionId &&
          !before.objectiveId &&
          !next.objectiveId) ||
          (next.mode === 'region' && before.regionId === next.regionId));
      const preserve =
        preserveCurrentView &&
        ((before.mode === 'explorer' && next.mode === 'explorer') || sameRegion);
      if (preserve) {
        next.view = next.view ?? sceneState.current.view;
      }
      if (atlas && next.mode === 'course' && !next.view) {
        next.view = defaultStudyView(atlas, contextElements ?? scopeElements);
      }
      const target = !!(next.structureId || next.meshId);
      const selected = next.mode !== 'explorer' && !target && !next.isolate ? [] : elements;
      const part = next.meshId ? atlas?.parts.find((p) => p.id === next.meshId) : undefined;
      const concept = next.structureId
        ? atlas?.concepts.find((c) => c.id === next.structureId)
        : undefined;
      const selection = course?.selections.find((s) => s.id === next.selectionId);
      setChosen(
        next.objectiveId
          ? null
          : part
            ? {id: concept?.id ?? part.conceptId, name: part.name, elements: selected}
            : concept
              ? {...concept, elements: selected}
              : selection
                ? {
                    id: selection.id,
                    name: selection.region?.label ?? selection.label,
                    elements: selected,
                  }
                : null,
      );
      setState((s) => ({
        ...s,
        selected,
        scope: scopeElements,
        context: contextElements,
        visible:
          next.mode !== 'explorer'
            ? ['skeletal']
            : before.mode === 'explorer'
              ? s.visible
              : DEFAULT_VISIBLE,
        isolate: next.objectiveId ? false : (next.isolate ?? false),
        explode: preserve ? s.explode : 0,
        rotate: false,
        view: next.view ?? 'three-quarter',
        reset: preserve ? s.reset : s.reset + 1,
      }));
      currentLink.current = next;
      setActiveLink(next);
      setPanel(target ? 'study' : 'browse');
      setFolded(false);
      setLinkError('');
      setSelectionError('');
      setExplorerTarget(null);
      setRouteLoading(false);
      setSceneReady(true);
      return next;
    },
    [atlas, course],
  );
  const navigate = useCallback(
    (next: AtlasLink, replace = false, preserveCurrentView = false) => {
      if (!atlas) return;
      try {
        const resolved = resolveAtlasLink(next, atlas, course);
        const hash = serializeAtlasLink(applyResolvedLink(resolved, preserveCurrentView));
        history[replace || location.hash === hash ? 'replaceState' : 'pushState'](
          null,
          '',
          `${location.pathname}${location.search}${hash}`,
        );
        appliedHash.current = hash;
      } catch (e) {
        invalidateLink(e instanceof Error ? e.message : 'This atlas link is unavailable.');
      }
    },
    [atlas, course, applyResolvedLink, invalidateLink],
  );
  useEffect(() => {
    const sync = () => {
      if (appliedHash.current === location.hash) return;
      try {
        const route = resolveAtlasRoute(
          location.hash,
          atlas,
          course,
          privateCourse.status === 'loading',
        );
        if (route.status === 'chooser') {
          setSceneReady(false);
          setRouteLoading(false);
          setLinkError('');
          setPanel('browse');
          setChosen(null);
          appliedHash.current = location.hash;
          return;
        }
        if (route.status === 'pending') {
          setSceneReady(false);
          setRouteLoading(true);
          return;
        }
        applyResolvedLink(route.resolved);
        appliedHash.current = location.hash;
      } catch (e) {
        invalidateLink(e instanceof Error ? e.message : 'Invalid atlas link.');
        appliedHash.current = location.hash;
      }
    };
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [atlas, course, privateCourse.status, applyResolvedLink, invalidateLink]);
  useEffect(() => {
    document.documentElement.lang = sceneReady && courseMode ? 'sl' : 'en';
    document.title =
      sceneReady && courseMode
        ? `${objective?.shortLabel ?? objective?.labels.sl ?? courseTerm?.labels.sl ?? courseSelection?.region?.label ?? courseSelection?.label ?? 'UNI'} · Lamina`
        : sceneReady && publicRegion
          ? `${publicRegion.label} · Lamina`
          : 'Lamina';
  }, [sceneReady, courseMode, courseTerm, courseSelection, objective, publicRegion]);
  const selectCourse = (selection: CourseSelection) => {
    if (course)
      navigate({
        mode: 'course',
        courseId: course.courseId,
        selectionId: selection.id,
        side: selection.id === activeLink.selectionId ? activeLink.side : undefined,
        layer: selection.id === activeLink.selectionId ? activeLink.layer : undefined,
      });
  };
  const selectObjective = (item: UnmappedObjective) => {
    if (course) navigate({mode: 'course', courseId: course.courseId, objectiveId: item.id});
  };
  const choose = useCallback(
    (c: Concept, meshId?: string) => {
      if (!atlas) return;
      focusStudy.current = !!pane.current?.contains(document.activeElement);
      const target = {structureId: c.id, meshId};
      try {
        const current = sceneReady ? currentLink.current : undefined;
        navigate(pickerTargetLink(atlas, target, current, course), false, true);
      } catch (e) {
        setPanel('browse');
        setSelectionError(
          e instanceof Error ? e.message : 'This structure cannot be opened in a region.',
        );
        setExplorerTarget({mode: 'explorer', ...target, isolate: false});
      }
    },
    [atlas, sceneReady, course, navigate],
  );
  const selectTerm = (term: CourseConcept) => choose(term);
  useEffect(() => {
    if (!atlas) return;
    return registerAtlasTools(atlas, (c) =>
      flushSync(() => {
        choose(c);
      }),
    );
  }, [atlas, choose]);
  const choosePart = (id: string) => {
    const part = parts.get(id);
    if (!part || !atlas) return;
    const taught = courseMode
      ? course?.concepts.find((term) => term.elements.includes(id))
      : undefined;
    const conceptId = labelConcepts?.get(id) ?? part.conceptId;
    const concept = taught ?? atlas.concepts.find((item) => item.id === conceptId);
    if (concept) choose(concept, id);
  };
  const clearRoute = () => {
    const next: AtlasLink = {mode: 'explorer'};
    currentLink.current = next;
    setActiveLink(next);
    setChosen(null);
    setLinkError('');
    const hash = serializeAtlasLink(next);
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    appliedHash.current = hash;
  };
  const setLayers = (visible: SystemId[]) => {
    clearRoute();
    setState((s) => ({
      ...s,
      selected: [],
      scope: undefined,
      context: undefined,
      isolate: false,
      visible,
    }));
  };
  const toggle = (id: SystemId) =>
    setLayers(
      state.visible.includes(id) ? state.visible.filter((x) => x !== id) : [...state.visible, id],
    );
  const reset = () => {
    if (publicRegion) {
      navigate(
        {
          mode: 'region',
          regionId: publicRegion.id,
          side: activeLink.side,
          layer: activeLink.layer,
          view: 'three-quarter',
        },
        true,
      );
    } else if (courseMode) {
      navigate(
        {
          mode: 'course',
          courseId: course!.courseId,
          selectionId:
            courseSelection?.id ??
            course?.selections.find((s) => s.id === objective?.contextSelectionId)?.id,
          side: activeLink.side,
          layer: activeLink.layer,
        },
        true,
      );
    } else {
      clearRoute();
      setState((s) => ({...initial, highlight: s.highlight, reset: s.reset + 1}));
      setPanel('browse');
    }
  };
  const patchSceneLink = (patch: Partial<AtlasLink>) => {
    const next = {...currentLink.current, ...patch};
    const hash = serializeAtlasLink(next);
    currentLink.current = next;
    setActiveLink(next);
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    appliedHash.current = hash;
  };
  const changeRegionView = (patch: StudyFilters) => {
    if (publicRegion)
      navigate({
        mode: 'region',
        regionId: publicRegion.id,
        side: activeLink.side,
        layer: activeLink.layer,
        ...patch,
        view: state.view,
      });
    else if (course && courseSelection)
      navigate({
        mode: 'course',
        courseId: course.courseId,
        selectionId: courseSelection.id,
        side: activeLink.side,
        layer: activeLink.layer,
        ...patch,
        view: state.view,
      });
  };
  const isolate = () => {
    const next = !state.isolate;
    setState((s) => ({...s, isolate: next, context: undefined, explode: 0}));
    patchSceneLink({isolate: next});
  };
  const changeView = (view: View) => {
    setState((s) => ({...s, view, reset: s.reset + 1, rotate: false}));
    patchSceneLink({view});
  };
  const home = () => {
    history.pushState(null, '', `${location.pathname}${location.search}`);
    appliedHash.current = '';
    setSceneReady(false);
    setRouteLoading(false);
    setLinkError('');
    setSelectionError('');
    setExplorerTarget(null);
    setPanel('browse');
  };
  const regionTitle = courseMode
    ? (objective?.shortLabel ??
      courseSelection?.region?.label ??
      courseSelection?.label ??
      'Fizioterapija')
    : (publicRegion?.label ?? 'Full Body Explorer');
  const clearSelection = () => {
    navigate(
      {...activeLink, view: state.view, structureId: undefined, meshId: undefined, isolate: false},
      false,
      true,
    );
  };
  const studySet = <StudySetButton atlas={atlas} onChoose={choose} sl={courseMode} />;
  const notice = selectionError && (
    <div className="selection-notice" role="alert">
      <span>{selectionError}</span>
      {explorerTarget && (
        <Button variant="outline" onClick={() => navigate(explorerTarget)}>
          Open in Explorer
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setSelectionError('')}
        aria-label="Dismiss selection notice"
      >
        <X size={15} />
      </Button>
    </div>
  );
  useEffect(() => {
    pane.current?.scrollTo(0, 0);
    if (panel === 'study' && focusStudy.current) {
      focusStudy.current = false;
      pane.current?.focus({preventScroll: true});
    }
  }, [
    panel,
    activeLink.structureId,
    activeLink.meshId,
    activeLink.regionId,
    activeLink.selectionId,
  ]);
  const labels = workspaceText[courseMode ? 'sl' : 'en'];
  const panelButton = (
    id: WorkspacePanel,
    label: string,
    icon: ReactNode,
    name = label,
    title = name,
  ) => (
    <button
      type="button"
      aria-pressed={panel === id}
      aria-label={name}
      title={title}
      onClick={() => {
        if (panel !== id && pane.current) pane.current.scrollTop = 0;
        setPanel(id);
        setFolded(false);
      }}
    >
      {icon}
      {label}
    </button>
  );
  const filterElements = publicRegion?.elements ?? courseSelection?.region?.elements;
  const bindings = courseTerm?.noteBindingIds ?? courseSelection?.noteBindingIds ?? [];
  if (!sceneReady)
    return (
      <RegionChooser
        studySet={studySet}
        routeNotice={notice}
        regions={regions}
        course={course}
        loading={catalogueState.status === 'loading'}
        error={linkError || (catalogueState.status === 'error' ? catalogueState.message : error)}
        pending={routeLoading}
        courseStatus={privateCourse.status}
        onNavigate={(next) => {
          if (!atlas) return;
          navigate(next);
        }}
      />
    );
  const highlight = state.highlight ?? DEFAULT_HIGHLIGHT;
  return (
    <main
      className={`studio ${courseMode ? 'course-mode' : ''} ${regional ? 'regional-mode' : ''}`}
      style={
        {
          '--highlight': `var(--highlight-${highlight}, ${HIGHLIGHTS[highlight]})`,
        } as React.CSSProperties
      }
      data-mode={courseMode ? 'course' : publicRegion ? 'region' : 'explorer'}
      data-region={publicRegion?.id ?? ''}
      data-selected-count={state.selected.length}
      data-context-count={state.context?.length ?? 0}
      data-active-structure={activeLink.structureId ?? ''}
      data-scope-count={state.scope?.length ?? 0}
      data-isolate={String(state.isolate)}
      data-camera-reset={state.reset}
    >
      <header className="studio-header identity">
        <button
          type="button"
          className="brand-home"
          onClick={home}
          aria-label={courseMode ? 'Lamina, začetna stran' : 'Lamina home'}
          title={courseMode ? 'Izberi predel' : 'Choose a region'}
        >
          <AtlasBrand />
        </button>
        <span className="studio-location">
          <ChevronRight size={14} />
          {courseMode ? 'UNI · Fizioterapija' : regional ? 'Regional atlas' : 'Explorer'}
        </span>
        <div className="header-tools">
          {studySet}
          <ThemeToggle sl={courseMode} />
          <CreditsButton compact sl={courseMode} />
        </div>
      </header>
      <section className="model-workspace" aria-labelledby="region-title">
        <div className="stage-heading">
          <div>
            <h1 id="region-title">{regionTitle}</h1>
            <p className="scene-state" role="status">
              {state.isolate
                ? courseMode
                  ? 'Samo izbrano'
                  : 'Isolated structure'
                : objective
                  ? state.context?.length
                    ? 'Okolica cilja'
                    : 'Cilj brez modela'
                  : courseMode
                    ? `${visibleCount} delov modela`
                    : `${visibleCount.toLocaleString('en')} ${visibleCount === 1 ? 'model part' : 'model parts'}`}
            </p>
          </div>
          {atlas && filterElements && !objective && (
            <RegionControls
              atlas={atlas}
              elements={filterElements}
              side={activeLink.side}
              layer={activeLink.layer}
              onChange={changeRegionView}
              sl={courseMode}
            />
          )}
        </div>
        <div className="stage-viewport">
          {atlas && (
            <Suspense fallback={null}>
              <AnatomyScene
                atlas={atlas}
                state={{...state, labelConcepts}}
                onSelect={choosePart}
                onProgress={(n) => {
                  setProgress(n);
                  if (n === 100) setError('');
                }}
                onError={setError}
              />
            </Suspense>
          )}
          {progress < 100 && !error && (
            <div className="loading glass" role="status">
              <Activity size={18} />
              <div>
                <strong id="loading-label">
                  {courseMode ? 'Priprava predela' : 'Preparing anatomy'}
                </strong>
                <span>
                  {progress}% ·{' '}
                  {state.scope?.length ?? state.context?.length ?? atlas?.parts.length ?? 0} pieces
                </span>
                <progress
                  className="loading-track"
                  aria-labelledby="loading-label"
                  value={progress}
                  max={100}
                />
              </div>
            </div>
          )}
          {error && (
            <div className="loading glass error" role="alert">
              <p>{error}</p>
              <Button variant="ghost" onClick={() => location.reload()}>
                Reload viewer
              </Button>
            </div>
          )}
        </div>
        <div className="stage-tools">
          <p className="stage-hint">
            {courseMode
              ? 'Povleci za vrtenje'
              : state.explode > 0.8
                ? 'Drag to pan'
                : 'Drag to orbit'}
          </p>
          <CameraControls
            atlas={atlas}
            state={state}
            side={activeLink.side}
            sl={courseMode}
            objective={!!objective}
            onView={changeView}
            onRotate={() => setState((s) => ({...s, rotate: !s.rotate}))}
            onReset={reset}
            onHighlight={(highlight) => {
              setState((s) => ({...s, highlight}));
              try {
                localStorage.setItem(HIGHLIGHT_STORAGE_KEY, highlight);
              } catch {}
            }}
            onExplode={(explode) =>
              setState((s) => ({
                ...s,
                explode,
                view: explode > 0.8 ? 'front' : s.view,
                rotate: false,
              }))
            }
          />
        </div>
      </section>
      <aside className="study-workspace" data-folded={folded} aria-label={labels.tools}>
        <nav className="workspace-nav" aria-label={labels.controls}>
          {regional && panelButton('regions', labels.regions, <MapIcon size={16} />)}
          {panelButton(
            'browse',
            regional ? labels.structures : 'Systems',
            regional ? <List size={16} /> : <Layers3 size={16} />,
          )}
          {panelButton(
            'search',
            labels.search,
            <Search size={16} />,
            labels.search,
            labels.searchHint,
          )}
          {hasTarget && panelButton('study', labels.card, <BookOpen size={16} />, labels.studyCard)}
          <button
            className="fold-workspace"
            type="button"
            aria-expanded={!folded}
            aria-controls="workspace-pane"
            aria-label={folded ? labels.expand : labels.collapse}
            onClick={() => setFolded(!folded)}
          >
            {folded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          </button>
        </nav>
        <div id="workspace-pane" className="workspace-pane" ref={pane} tabIndex={-1}>
          {notice}
          {panel === 'regions' && publicRegion && (
            <RegionPanel regions={regions} activeId={publicRegion.id} onNavigate={navigate} />
          )}
          {panel === 'regions' && courseMode && course && (
            <CoursePanel
              course={course}
              selectionId={courseSelection?.id}
              objectiveId={objective?.id}
              onSelection={selectCourse}
              onObjective={selectObjective}
            />
          )}
          {panel === 'browse' && publicRegion && (
            <RegionInspector
              key={publicRegion.id}
              parts={parts}
              scope={state.scope ?? []}
              selectedIds={state.selected}
              onPart={choosePart}
            />
          )}
          {panel === 'browse' && courseMode && course && runtime && (
            <CourseInspector
              course={course}
              links={runtime.links}
              scopeElements={state.scope}
              selectedIds={state.selected}
              target={hasTarget ? (chosen ?? undefined) : undefined}
              side={activeLink.side}
              selection={courseSelection}
              term={courseTerm}
              objective={objective}
              mesh={activeLink.meshId ? parts.get(activeLink.meshId) : undefined}
              parts={parts}
              isolate={state.isolate}
              context={!!state.context?.length}
              onTerm={selectTerm}
              onPart={choosePart}
              onContext={() => navigate({...activeLink, context: !activeLink.context})}
            />
          )}
          {panel === 'browse' && !regional && (
            <section className="systems-panel" aria-label="Anatomical layers">
              <div className="pane-heading">
                <h2 className="pane-title">Body systems</h2>
                <span>{activeSystems.length}</span>
              </div>
              <div className="layer-presets">
                <Button
                  variant="ghost"
                  aria-pressed={activeSystems.every((x) => state.visible.includes(x.id))}
                  onClick={() => setLayers(activeSystems.map((x) => x.id))}
                >
                  All
                </Button>
                <Button
                  variant="ghost"
                  aria-pressed={state.visible.length === 1 && state.visible[0] === 'skeletal'}
                  onClick={() => setLayers(['skeletal'])}
                >
                  Skeleton
                </Button>
                <Button
                  variant="ghost"
                  aria-pressed={
                    state.visible.length === 6 &&
                    [
                      'cardiac',
                      'respiratory',
                      'digestive',
                      'urinary',
                      'endocrine',
                      'reproductive',
                    ].every((id) => state.visible.includes(id as SystemId))
                  }
                  onClick={() =>
                    setLayers([
                      'cardiac',
                      'respiratory',
                      'digestive',
                      'urinary',
                      'endocrine',
                      'reproductive',
                    ])
                  }
                >
                  Organs
                </Button>
              </div>
              <div className="system-list">
                {activeSystems.map((s) => (
                  <div
                    className={`system-row ${state.visible.includes(s.id) ? 'enabled' : ''}`}
                    key={s.id}
                  >
                    <Button
                      variant="ghost"
                      className="system-name"
                      title={`Show only ${s.name.toLowerCase()}`}
                      onClick={() => setLayers([s.id])}
                    >
                      <span className="system-dot" style={{background: s.color}} />
                      {s.name}
                      <span className="system-count">{counts[s.id]}</span>
                    </Button>
                    <Switch
                      checked={state.visible.includes(s.id)}
                      onCheckedChange={() => toggle(s.id)}
                      aria-label={`Show ${s.name.toLowerCase()}`}
                    />
                  </div>
                ))}
              </div>
              <div className="panel-foot">
                <span>{visibleCount.toLocaleString()} pieces visible</span>
                <Button variant="ghost" onClick={() => setLayers([])}>
                  Hide all
                </Button>
              </div>
            </section>
          )}
          {panel === 'search' && (
            <Suspense
              fallback={
                <p role="status">{courseMode ? 'Nalaganje iskanja…' : 'Opening search…'}</p>
              }
            >
              <AnatomySearch
                sl={courseMode}
                results={results}
                query={query}
                courseTerms={courseTerms}
                onChoose={choose}
                onQuery={setQuery}
              />
            </Suspense>
          )}
          {panel === 'study' && atlas && chosen && hasTarget && (
            <StructureStudyCard
              atlas={atlas}
              target={chosen}
              meshId={activeLink.meshId}
              selectedParts={selectedParts}
              isolate={state.isolate}
              onIsolate={isolate}
              onClear={clearSelection}
              onPart={choosePart}
              onChoose={choose}
              term={courseTerm}
              sl={courseMode}
              courseNotes={
                courseMode && course && runtime && bindings.length > 0 ? (
                  <SourceLinks course={course} links={runtime.links} ids={bindings} />
                ) : undefined
              }
            />
          )}
        </div>
        {panel !== 'study' && (
          <div className="scene-share">
            <CopySceneLink sl={courseMode} />
          </div>
        )}
      </aside>
    </main>
  );
}
