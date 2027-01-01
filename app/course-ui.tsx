import {useEffect, useRef, useState} from 'react';
import {ArrowUpRight, BookOpen, ChevronRight, Focus} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/ui/badge';
import type {Part, Concept} from './anatomy';
import {partSide, hasSourceSideConflict, type StudySide} from './study-region';
import type {
  CourseOverlay,
  CourseLinks,
  CourseConcept,
  CourseSelection,
  UnmappedObjective,
  Evidence,
  Laterality,
} from './course';
import {matchesSearch} from './search';
import {courseSourceUrl, noteSourceLinks, sourcePdfLabel} from './course-sources';

const SIDES: Record<Laterality, string> = {
  right: 'Desno',
  left: 'Levo',
  bilateral: 'Obe strani',
  midline: 'Sredinska',
};
const EVIDENCE: Record<Evidence, string> = {
  'course-material': 'Učno gradivo',
  'student-reported-emphasis': 'Poudarek · zapis študenta',
  bonus: 'Dodatno · bonus',
};

export function CoursePanel({
  course,
  selectionId,
  objectiveId,
  onSelection,
  onObjective,
}: {
  course: CourseOverlay;
  selectionId?: string;
  objectiveId?: string;
  onSelection: (selection: CourseSelection) => void;
  onObjective: (objective: UnmappedObjective) => void;
}) {
  const [query, setQuery] = useState('');
  const terms = new Map(course.concepts.map((term) => [term.id, term]));
  const selections = course.selections.filter((selection) =>
    matchesSearch(query, [
      selection.label,
      selection.region?.label,
      selection.id,
      ...selection.conceptIds.flatMap((id) => {
        const term = terms.get(id);
        return term ? [term.labels.sl, term.labels.la, term.name, term.id] : [];
      }),
    ]),
  );
  const objectives = course.unmappedObjectives.filter((objective) =>
    matchesSearch(query, [
      objective.shortLabel,
      objective.labels.sl,
      objective.labels.la,
      objective.id,
    ]),
  );
  return (
    <section className="course-panel" aria-label="Predeli" lang="sl">
      <h2 className="pane-title">Študijski predeli</h2>
      <label className="course-search">
        Poišči predel ali strukturo
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Ime, latinsko ime ali ID"
        />
      </label>
      {query && (
        <p className="course-search-status" role="status">
          {selections.length} predelov · {objectives.length} ciljev v viru
        </p>
      )}
      <div className="course-panel-scroll">
        <nav className="course-selection-list" aria-label="Anatomski izbori">
          {selections.map((selection) => (
            <Button
              variant="ghost"
              key={selection.id}
              aria-pressed={selectionId === selection.id && !objectiveId}
              onClick={() => onSelection(selection)}
            >
              <span className="course-index">
                {String(course.selections.indexOf(selection) + 1).padStart(2, '0')}
              </span>
              <span>{selection.region?.label ?? selection.label}</span>
              <ChevronRight size={14} />
            </Button>
          ))}
        </nav>
        {objectives.length > 0 && (
          <details className="unmapped-list" open={objectiveId || query ? true : undefined}>
            <summary>
              Prepoznaj v viru <Badge variant="outline">{objectives.length}</Badge>
            </summary>

            {objectives.map((objective) => (
              <Button
                variant="ghost"
                key={objective.id}
                aria-pressed={objective.id === objectiveId}
                onClick={() => onObjective(objective)}
              >
                <span>
                  {objective.shortLabel || objective.labels.sl}
                  <small lang="la">{objective.labels.la}</small>
                </span>
                <ArrowUpRight size={14} />
              </Button>
            ))}
          </details>
        )}
      </div>
      <details className="course-scope">
        <summary>O gradivu</summary>
        <p>{course.scopeNote}</p>
      </details>
    </section>
  );
}

export function SourceLinks({
  course,
  links,
  ids,
}: {
  course: CourseOverlay;
  links: CourseLinks;
  ids: string[];
}) {
  return (
    <section className="course-sources" aria-label="Zapiski in viri">
      <h3>
        <BookOpen size={14} /> Zapiski in viri
      </h3>
      {ids.map((id) => {
        const binding = course.noteBindings[id];
        if (!binding) return null;
        const {native, browser, heading} = noteSourceLinks(binding.note, links);
        return (
          <div className="course-source-binding" key={id}>
            <span className="source-heading">{heading}</span>
            <div className="course-source-actions">
              {native && (
                <a href={native}>
                  <BookOpen size={13} /> Zapisek
                </a>
              )}
              {browser && (
                <a href={browser} target="_blank" rel="noreferrer">
                  {native ? 'Zapisek v brskalniku' : 'Zapisek'} <ArrowUpRight size={12} />
                </a>
              )}
              <a
                href={courseSourceUrl(id, {kind: 'pdf', page: binding.courseSource.page})}
                target="_blank"
                rel="noreferrer"
              >
                {sourcePdfLabel(binding.courseSource.path, binding.courseSource.page)}
                <ArrowUpRight size={12} />
              </a>
              {binding.figures.map((figure, index) => (
                <a
                  href={courseSourceUrl(id, {kind: 'figure', index})}
                  key={figure.path}
                  target="_blank"
                  rel="noreferrer"
                >
                  Slika{binding.figures.length > 1 ? ` ${index + 1}` : ''}
                  {figure.laterality ? ` · ${SIDES[figure.laterality].toLowerCase()}` : ''}
                  <ArrowUpRight size={12} />
                </a>
              ))}
              {binding.capture && (
                <a
                  className="capture-link"
                  href={courseSourceUrl(id, {kind: 'capture'})}
                  target="_blank"
                  rel="noreferrer"
                >
                  Prvotni zapis <ArrowUpRight size={12} />
                </a>
              )}
            </div>
            {!native && !browser && (
              <p className="course-source-unavailable">
                Pot do zapiska še ni nastavljena. Cilj:{' '}
                <span>
                  {binding.note.path} → {binding.note.heading}
                </span>
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}

export function CourseInspector({
  course,
  links,
  selection,
  term,
  objective,
  mesh,
  parts,
  isolate,
  context,
  onTerm,
  onPart,
  onContext,
  scopeElements,
  selectedIds,
  target,
  side,
}: {
  course: CourseOverlay;
  links: CourseLinks;
  selection?: CourseSelection;
  term?: CourseConcept;
  objective?: UnmappedObjective;
  mesh?: Part;
  parts: Map<string, Part>;
  isolate: boolean;
  context: boolean;
  scopeElements?: string[];
  selectedIds: string[];
  target?: Concept;
  side?: StudySide;
  onTerm: (term: CourseConcept) => void;
  onPart: (id: string) => void;
  onContext: () => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [query, setQuery] = useState('');
  useEffect(() => setQuery(''), [selection?.id, objective?.id]);
  const terms = new Map(course.concepts.map((item) => [item.id, item]));
  const scope = new Set(scopeElements ?? selection?.elements ?? []),
    selected = new Set(selectedIds);
  const title = objective
    ? objective.shortLabel || objective.labels.sl
    : (selection?.region?.label ?? selection?.label);
  const bindings =
    objective?.noteBindingIds ?? term?.noteBindingIds ?? selection?.noteBindingIds ?? [];
  const taught = selection?.conceptIds.map((id) => terms.get(id)!).filter(Boolean) ?? [];
  const claimed = new Set<string>();
  const rows: {
    id: string;
    label: string;
    latin?: string;
    english: string;
    elements: string[];
    term?: CourseConcept;
    part?: Part;
  }[] = [];
  for (const item of taught) {
    const elements = item.elements.filter((id) => scope.has(id));
    if (!elements.length) continue;
    elements.forEach((id) => claimed.add(id));
    rows.push({
      id: item.id,
      label: item.labels.sl,
      latin: item.labels.la,
      english: item.name,
      elements,
      term: item,
    });
  }
  const other = [...scope]
    .filter((id) => !claimed.has(id))
    .map((id) => parts.get(id))
    .filter((part): part is Part => !!part)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', {numeric: true}));
  for (const part of other)
    rows.push({id: part.id, label: part.name, english: part.name, elements: [part.id], part});
  const filteredRows = rows.filter((row) =>
    matchesSearch(query, [row.label, row.latin, row.english, row.id, ...row.elements]),
  );
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    current?.scrollIntoView({block: 'nearest', inline: 'nearest'});
  }, [selectedIds]);
  const pickedName = mesh && !term ? mesh.name : (term?.labels.sl ?? target?.name);
  const pickedSideConflict = hasSourceSideConflict(mesh ? [mesh.id] : (target?.elements ?? []));
  const pickedSide = pickedSideConflict
    ? null
    : mesh
      ? partSide(mesh)
      : side === 'both'
        ? null
        : side;
  const regionSideConflict = hasSourceSideConflict(selection?.region?.elements ?? []);
  return (
    <section className="course-detail" lang="sl">
      <h2 className="pane-title">{objective ? title : 'Strukture v predelu'}</h2>
      <div className="detail-scroll" key={objective?.id ?? selection?.id}>
        {objective ? (
          <>
            <p className="unmapped-notice">Ni označeno v 3D — prepoznaj na sliki.</p>
            <div className="course-terminology">
              <span>
                Latinsko<strong lang="la">{objective.labels.la}</strong>
              </span>
            </div>
            {context && (
              <p className="context-explanation" role="status">
                Okoliške strukture; cilj ni označen.
              </p>
            )}
            <details className="mapping-reason">
              <summary>Vir in omejitev</summary>
              <p>{EVIDENCE[objective.evidence]}</p>
              <p lang="en">{objective.reason}</p>
            </details>
            <SourceLinks course={course} links={links} ids={bindings} />
          </>
        ) : (
          <>
            <div
              className={`region-selection${pickedSideConflict ? ' source-side-conflict' : ''}`}
              role="status"
              aria-live="polite"
            >
              {pickedName ? (
                <>
                  <strong>{pickedName}</strong>
                  {pickedSideConflict ? (
                    <span className="picked-side">Neskladna oznaka strani v viru</span>
                  ) : (
                    pickedSide && <span className="picked-side">{SIDES[pickedSide]}</span>
                  )}
                  <small>{isolate ? 'Samo izbrano' : 'Označeno v predelu'}</small>
                  {term?.labels.la && <small lang="la">{term.labels.la}</small>}
                </>
              ) : (
                <span>{scope.size} struktur · sestavljen predel</span>
              )}
            </div>
            <label className="course-search">
              Poišči v vidnem predelu
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Ime, latinsko ime ali ID"
              />
            </label>
            {query && (
              <p className="course-search-status" role="status">
                {filteredRows.length} / {rows.length} struktur · filter ne spremeni 3D izbora
              </p>
            )}
            <ol className="course-terms" ref={list} aria-label="Strukture v predelu">
              {filteredRows.map((row) => (
                <li key={row.id}>
                  <Button
                    variant="ghost"
                    aria-pressed={row.elements.some((id) => selected.has(id))}
                    data-mesh={row.part?.id}
                    data-course-term={row.term ? 'true' : 'false'}
                    title={
                      row.term
                        ? `${row.english} · oznaka iz gradiva`
                        : `${row.english} · izvorno ime v atlasu, brez potrjene oznake iz gradiva`
                    }
                    onClick={() => (row.term ? onTerm(row.term) : onPart(row.part!.id))}
                  >
                    <span className="course-index">{rows.indexOf(row) + 1}</span>
                    <span className="course-term-name">
                      <strong lang={row.term ? 'sl' : 'en'}>{row.label}</strong>
                      {row.latin && <span lang="la">{row.latin}</span>}
                    </span>
                    {row.term && <span className="course-source-dot" aria-label="V gradivu" />}
                  </Button>
                </li>
              ))}
            </ol>
            <div className="region-legend">
              <span className="course-source-dot" /> Iz gradiva · ostalo: izvorna imena
            </div>
            {selection?.orderDescription && (
              <details className="course-order">
                <summary>Zaporedje in poudarek</summary>
                <p>{selection.orderDescription}</p>
                <p>{EVIDENCE[selection.evidence]}</p>
              </details>
            )}
            {bindings.length > 0 && (
              <details className="source-disclosure">
                <summary>{term ? 'Zapisek in viri' : 'Viri predela'}</summary>
                {selection?.region?.label && <p>{selection.label}</p>}
                {regionSideConflict && (
                  <p className="context-note">
                    Dva modela flexor pollicis brevis imata neskladno oznako strani; prikazana sta
                    samo pri izbiri Obe.
                  </p>
                )}
                <SourceLinks course={course} links={links} ids={bindings} />
              </details>
            )}
            {target && (
              <details className="mapping-reason">
                <summary>Podatki o strukturi</summary>
                <p lang="en">{target.name}</p>
                <p>
                  {target.id}
                  {mesh ? ` · ${mesh.id}` : ''}
                </p>
                {term ? (
                  <p>{SIDES[term.laterality]} · izraz iz gradiva</p>
                ) : (
                  <p>Izvorno ime v atlasu. Izpitna zahteva ni določena.</p>
                )}
              </details>
            )}
          </>
        )}
      </div>
      {objective && (
        <Button variant="outline" className="context-action" onClick={onContext}>
          <Focus size={17} />
          {context ? 'Skrij okolico' : 'Pokaži okolico'}
        </Button>
      )}
    </section>
  );
}
