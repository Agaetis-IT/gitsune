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
}

export const METRICS: Record<Density, Metrics> = {
  compact: { rowH: 28, colW: 18, lineW: 3.5, stationR: 5, cornerR: 9, graphPad: 14 },
  detailed: { rowH: 46, colW: 24, lineW: 5, stationR: 7, cornerR: 12, graphPad: 16 },
};

export const colX = (col: number, m: Metrics): number => m.graphPad + col * m.colW;

export const rowTop = (row: number, m: Metrics): number => row * m.rowH;

export const rowCenterY = (row: number, m: Metrics): number => row * m.rowH + m.rowH / 2;

/** Width needed to draw `maxCols` columns. */
export function graphContentWidth(maxCols: number, m: Metrics): number {
  return m.graphPad * 2 + Math.max(0, maxCols - 1) * m.colW;
}

/** Larger stations, so that two initials fit in them. */
export const INITIALS_METRICS: Record<Density, Metrics> = {
  compact: { rowH: 30, colW: 24, lineW: 3.5, stationR: 10, cornerR: 10, graphPad: 16 },
  detailed: { rowH: 50, colW: 32, lineW: 5, stationR: 13, cornerR: 13, graphPad: 18 },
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
  };
}
