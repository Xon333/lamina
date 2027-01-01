import type {Part} from './anatomy';

type Point = {x: number; y: number};
type Rect = {left: number; top: number; right: number; bottom: number};

function overlaps(a: Rect, b: Rect) {
  return (
    a.left < b.right + 4 && a.right > b.left - 4 && a.top < b.bottom + 4 && a.bottom > b.top - 4
  );
}

function labelPosition(anchor: Point, width: number, height: number, stage: Rect, blocked: Rect[]) {
  for (const side of ['right', 'left'] as const) {
    const left = side === 'right' ? anchor.x + 14 : anchor.x - width - 14;
    const top = anchor.y - height / 2;
    const box = {left, top, right: left + width, bottom: top + height};
    if (
      left < stage.left + 4 ||
      top < stage.top + 4 ||
      box.right > stage.right - 4 ||
      box.bottom > stage.bottom - 4
    )
      continue;
    const leaderAndButton = {
      ...box,
      left: Math.min(left, anchor.x),
      right: Math.max(box.right, anchor.x),
    };
    if (!blocked.some((rect) => overlaps(leaderAndButton, rect)))
      return {box, side, leaderAndButton};
  }
  return null;
}

const panels =
  '.detail-sheet, .studio-header, .region-panel, .course-panel, .view-controls, .bottom-dock, .search-panel, .scene-state, .studio-footer';

export function createElbowLabels(
  host: HTMLElement,
  parts: readonly Part[],
  concepts: ReadonlyMap<string, string>,
  choose: (index: number) => void,
  invalidate: () => void,
) {
  let sizesDirty = true;
  const sizeObserver = new ResizeObserver(() => {
    sizesDirty = true;
    invalidate();
  });
  const panelSettled = (event: TransitionEvent) => {
    if (event.target instanceof Element && event.target.matches(panels)) invalidate();
  };
  document.addEventListener('transitionend', panelSettled);
  let inspector: Element | null = null;
  const labels = parts.flatMap((part, index) => {
    if (!concepts.has(part.id)) return [];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'anatomy-label';
    button.textContent = part.name;
    button.dataset.mesh = part.id;
    button.tabIndex = -1;
    button.style.visibility = 'hidden';
    button.onclick = () => choose(index);
    host.appendChild(button);
    sizeObserver.observe(button);
    return [{index, button, width: 0, height: 0}];
  });
  return {
    update(selected: Set<string>, anchorFor: (index: number) => Point | null) {
      const stage = host.getBoundingClientRect();
      const sheet = document.querySelector('.detail-sheet');
      if (inspector !== sheet) {
        if (inspector) sizeObserver.unobserve(inspector);
        if (sheet) sizeObserver.observe(sheet);
        inspector = sheet;
      }
      const blocked: Rect[] = Array.from(document.querySelectorAll(panels), (panel) =>
        panel.getBoundingClientRect(),
      ).filter((box) => box.width && box.height);
      if (sizesDirty) {
        for (const label of labels) {
          label.width = label.button.offsetWidth;
          label.height = label.button.offsetHeight;
        }
        sizesDirty = false;
      }
      const priority = (index: number) => Number(selected.has(parts[index].id));
      const placements = labels
        .sort((a, b) => priority(b.index) - priority(a.index) || a.index - b.index)
        .map((label) => {
          const anchor = anchorFor(label.index);
          const position =
            anchor &&
            labelPosition(
              {x: stage.left + anchor.x, y: stage.top + anchor.y},
              label.width,
              label.height,
              stage,
              blocked,
            );
          if (position) blocked.push(position.leaderAndButton);
          return {label, position};
        });
      for (const {
        label: {index, button},
        position,
      } of placements) {
        button.tabIndex = position ? 0 : -1;
        button.style.visibility = position ? 'visible' : 'hidden';
        button.setAttribute('aria-pressed', String(selected.has(parts[index].id)));
        if (position) {
          button.dataset.side = position.side;
          button.style.left = `${position.box.left - stage.left}px`;
          button.style.top = `${position.box.top - stage.top}px`;
        }
      }
    },
    dispose() {
      document.removeEventListener('transitionend', panelSettled);
      sizeObserver.disconnect();
      for (const {button} of labels) {
        button.onclick = null;
        button.remove();
      }
    },
  };
}
