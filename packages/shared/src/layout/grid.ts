export const GRID_COLUMNS = 12;
export const MAX_GRID_Y = 200;

export type GridStep = 1 | 0.5;

export interface GridRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
}

export function snapToStep(value: number, step: GridStep = 1): number {
  if (step === 0.5) {
    return Math.round(value * 2) / 2;
  }
  return Math.round(value);
}

export function rectanglesOverlap(a: GridRect, b: GridRect): boolean {
  if (a.id === b.id) return false;
  return (
    a.x < b.x + b.w - 1e-6 &&
    a.x + a.w > b.x + 1e-6 &&
    a.y < b.y + b.h - 1e-6 &&
    a.y + a.h > b.y + 1e-6
  );
}

export function clampGridRect<T extends GridRect>(
  rect: T,
  cols = GRID_COLUMNS,
  step: GridStep = 1,
): T {
  const minUnit = step;
  const minW = Math.max(minUnit, Math.min(rect.minW ?? 1, cols));
  const minH = Math.max(minUnit, rect.minH ?? 1);
  const w = Math.max(minW, Math.min(snapToStep(rect.w, step), cols));
  const h = Math.max(minH, Math.min(snapToStep(rect.h, step), 24));
  const x = Math.max(0, Math.min(snapToStep(rect.x, step), cols - w));
  const y = Math.max(0, Math.min(snapToStep(rect.y, step), MAX_GRID_Y));
  return { ...rect, x, y, w, h };
}

/**
 * Resolves grid collisions by pushing colliding items downward in a deterministic cascade.
 * Anchored item (movedId) keeps its target coordinates; any overlapping items move below it.
 */
export function resolveCollisions<T extends GridRect>(
  items: readonly T[],
  movedId?: string,
  cols = GRID_COLUMNS,
  step: GridStep = 1,
): T[] {
  const next = items.map((item) => clampGridRect(item, cols, step));
  const byId = new Map<string, T>();
  for (const item of next) {
    byId.set(item.id, item);
  }

  const queue: string[] = [];
  if (movedId && byId.has(movedId)) {
    queue.push(movedId);
  } else {
    const sorted = [...next].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
    for (const item of sorted) {
      queue.push(item.id);
    }
  }

  let iterations = 0;
  const maxIterations = Math.max(64, next.length * next.length * 4);

  while (queue.length > 0 && iterations < maxIterations) {
    iterations += 1;
    const anchorId = queue.shift()!;
    const anchor = byId.get(anchorId);
    if (!anchor) continue;

    const candidates = next
      .filter((other) => other.id !== anchor.id)
      .sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));

    for (const other of candidates) {
      if (other.id === movedId) continue;
      if (rectanglesOverlap(anchor, other)) {
        const pushedY = Math.min(MAX_GRID_Y, snapToStep(anchor.y + anchor.h, step));
        if (other.y < pushedY) {
          other.y = pushedY;
          queue.push(other.id);
        }
      }
    }
  }

  return next;
}

/**
 * Finds the first non-overlapping top-left position for a widget of size (w, h).
 */
export function findNextAvailablePosition(
  items: readonly GridRect[],
  rawW: number,
  rawH: number,
  cols = GRID_COLUMNS,
  step: GridStep = 1,
): { x: number; y: number; w: number; h: number } {
  const w = Math.max(step, Math.min(snapToStep(rawW, step), cols));
  const h = Math.max(step, Math.min(snapToStep(rawH, step), 24));
  const maxY = items.reduce((acc, item) => Math.max(acc, item.y + item.h), 0);

  for (let y = 0; y <= maxY + 1; y = snapToStep(y + step, step)) {
    for (let x = 0; x <= cols - w + 1e-6; x = snapToStep(x + step, step)) {
      const probe: GridRect = { id: "__probe__", x, y, w, h };
      const collides = items.some((item) => rectanglesOverlap(probe, item));
      if (!collides) {
        return { x, y, w, h };
      }
    }
  }

  return { x: 0, y: Math.min(MAX_GRID_Y, snapToStep(maxY, step)), w, h };
}

export function sortForDesktop<T extends { y: number; x: number; id: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
}

export function sortForMobile<
  T extends { mobileOrder: number; y: number; x: number; id: string },
>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) => a.mobileOrder - b.mobileOrder || a.y - b.y || a.x - b.x || a.id.localeCompare(b.id),
  );
}
