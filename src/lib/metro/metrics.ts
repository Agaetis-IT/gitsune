export type Density = "compact" | "detailed";

/** Sizes in CSS pixels. */
export interface Metrics {
  rowH: number;
  colW: number;
  lineW: number;
  stationR: number;
  /** Radius of the rounded corners of connectors. */
  cornerR: number;
  /** Space left and right of the lane columns. */
  graphPad: number;
  /** Distance between two stacked labels of a row that is opened (see `openRows`). */
  lineStep: number;
  /**
   * Rows opened to show every label of their commit, one under the other: row -> number of
   * labels. Such a row is taller (by `lineStep` for each label after the first); its station
   * and its text stay on the first line.
   */
  openRows?: ReadonlyMap<number, number>;
}

export const METRICS: Record<Density, Metrics> = {
  compact: { rowH: 28, colW: 18, lineW: 3.5, stationR: 5, cornerR: 9, graphPad: 14, lineStep: 22 },
  detailed: { rowH: 46, colW: 24, lineW: 5, stationR: 7, cornerR: 12, graphPad: 16, lineStep: 28 },
};

export const colX = (col: number, m: Metrics): number => m.graphPad + col * m.colW;

/** Extra height of a row opened for `lines` labels. */
const extraOf = (lines: number, m: Metrics): number => Math.max(0, lines - 1) * m.lineStep;

const sortedCache = new WeakMap<
  ReadonlyMap<number, number>,
  { step: number; list: Array<[row: number, extra: number]> }
>();

/** The opened rows in order, with the extra height each adds. */
function openList(m: Metrics): Array<[row: number, extra: number]> {
  const open = m.openRows;
  if (!open || open.size === 0) return [];
  const known = sortedCache.get(open);
  if (known && known.step === m.lineStep) return known.list;
  const list = [...open]
    .map(([row, lines]): [number, number] => [row, extraOf(lines, m)])
    .sort((a, b) => a[0] - b[0]);
  sortedCache.set(open, { step: m.lineStep, list });
  return list;
}

/** Height of a row: `rowH`, and more when it is opened. */
export const rowHeight = (row: number, m: Metrics): number =>
  m.rowH + extraOf(m.openRows?.get(row) ?? 1, m);

export function rowTop(row: number, m: Metrics): number {
  let top = row * m.rowH;
  for (const [open, extra] of openList(m)) {
    if (open >= row) break;
    top += extra;
  }
  return top;
}

/** The station of a row, and its first line of labels, are at the middle of its first `rowH`. */
export const rowCenterY = (row: number, m: Metrics): number => rowTop(row, m) + m.rowH / 2;

/** Height of `total` rows. */
export const contentHeight = (total: number, m: Metrics): number =>
  total * m.rowH + openList(m).reduce((sum, [, extra]) => sum + extra, 0);

/** Where a height (content coordinates) is, as a row and the part of that row above it (0 to 1). */
export function rowPositionAt(y: number, m: Metrics): number {
  let offset = 0;
  for (const [open, extra] of openList(m)) {
    const top = open * m.rowH + offset;
    if (y < top) break;
    const height = m.rowH + extra;
    if (y < top + height) return open + (y - top) / height;
    offset += extra;
  }
  return (y - offset) / m.rowH;
}

/** The height (content coordinates) of a position given by `rowPositionAt`. */
export function yOfRowPosition(position: number, m: Metrics): number {
  const row = Math.max(0, Math.floor(position));
  return rowTop(row, m) + (position - row) * rowHeight(row, m);
}

/** Width needed to draw `maxCols` columns. */
export function graphContentWidth(maxCols: number, m: Metrics): number {
  return m.graphPad * 2 + Math.max(0, maxCols - 1) * m.colW;
}

/** Larger stations, so that two initials fit in them. */
export const INITIALS_METRICS: Record<Density, Metrics> = {
  compact: {
    rowH: 30,
    colW: 24,
    lineW: 3.5,
    stationR: 10,
    cornerR: 10,
    graphPad: 16,
    lineStep: 23,
  },
  detailed: { rowH: 50, colW: 32, lineW: 5, stationR: 13, cornerR: 13, graphPad: 18, lineStep: 28 },
};

/** The sizes to use: with initials in the stations they are bigger. */
export const metricsFor = (density: Density, initials: boolean): Metrics =>
  initials ? INITIALS_METRICS[density] : METRICS[density];

/** How far the graph can be zoomed (1 is the size of the density). */
export const ZOOM = { min: 0.5, max: 2, initial: 1 } as const;

export const clampZoom = (zoom: number): number =>
  Number.isFinite(zoom)
    ? Math.round(Math.min(ZOOM.max, Math.max(ZOOM.min, zoom)) * 100) / 100
    : ZOOM.initial;

/** The sizes of a density at a zoom, in screen pixels. Rows keep a whole number of pixels. */
export function scaleMetrics(m: Metrics, zoom: number): Metrics {
  if (zoom === 1) return m;
  return {
    rowH: Math.max(1, Math.round(m.rowH * zoom)),
    colW: m.colW * zoom,
    lineW: m.lineW * zoom,
    stationR: m.stationR * zoom,
    cornerR: m.cornerR * zoom,
    graphPad: m.graphPad * zoom,
    lineStep: m.lineStep * zoom,
    openRows: m.openRows,
  };
}

/** The sizes to draw with once the canvas is scaled by `zoom`: the ones of the density. */
export function unscaleMetrics(m: Metrics, zoom: number): Metrics {
  if (zoom === 1) return m;
  return {
    rowH: m.rowH / zoom,
    colW: m.colW / zoom,
    lineW: m.lineW / zoom,
    stationR: m.stationR / zoom,
    cornerR: m.cornerR / zoom,
    graphPad: m.graphPad / zoom,
    lineStep: m.lineStep / zoom,
    openRows: m.openRows,
  };
}
