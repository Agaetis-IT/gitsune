import { describe, expect, it } from "vitest";
import {
  clampZoom,
  contentHeight,
  METRICS,
  rowCenterY,
  rowHeight,
  rowPositionAt,
  rowTop,
  scaleMetrics,
  unscaleMetrics,
  yOfRowPosition,
  ZOOM,
} from "./metrics";

describe("zoom", () => {
  it("keeps the zoom in its range and drops what is not a number", () => {
    expect(clampZoom(0.1)).toBe(ZOOM.min);
    expect(clampZoom(9)).toBe(ZOOM.max);
    expect(clampZoom(1.2345)).toBe(1.23);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it("scales the sizes and keeps whole rows", () => {
    const m = scaleMetrics(METRICS.compact, 1.5);
    expect(m.rowH).toBe(42);
    expect(m.colW).toBe(27);
    expect(m.stationR).toBe(7.5);
    expect(scaleMetrics(METRICS.compact, 0.5).rowH).toBe(14);
    expect(scaleMetrics(METRICS.compact, 1)).toBe(METRICS.compact);
  });

  it("gives back the sizes of the density when the canvas is scaled", () => {
    const back = unscaleMetrics(scaleMetrics(METRICS.detailed, 0.75), 0.75);
    expect(back.colW).toBeCloseTo(METRICS.detailed.colW);
    expect(back.lineW).toBeCloseTo(METRICS.detailed.lineW);
    // Rows are rounded on screen: 46 * 0.75 = 34.5 -> 35.
    expect(back.rowH * 0.75).toBe(35);
  });
});

describe("opened rows", () => {
  const base = METRICS.compact; // rowH 28, lineStep 22
  const m = { ...base, openRows: new Map([[2, 4]]) }; // row 2 shows 4 labels: 3 more lines

  it("makes an opened row taller by a line for each label after the first", () => {
    expect(rowHeight(2, m)).toBe(28 + 3 * 22);
    expect(rowHeight(1, m)).toBe(28);
    expect(rowHeight(2, base)).toBe(28);
  });

  it("pushes the rows below it down, and keeps its station on the first line", () => {
    expect(rowTop(2, m)).toBe(56);
    expect(rowCenterY(2, m)).toBe(70);
    expect(rowTop(3, m)).toBe(84 + 66);
    expect(contentHeight(10, m)).toBe(280 + 66);
  });

  it("finds the row at a height, the extra lines belonging to the opened row", () => {
    expect(Math.floor(rowPositionAt(10, m))).toBe(0);
    expect(Math.floor(rowPositionAt(60, m))).toBe(2);
    expect(Math.floor(rowPositionAt(140, m))).toBe(2);
    expect(Math.floor(rowPositionAt(150, m))).toBe(3);
  });

  it("goes from a height to a position and back", () => {
    for (const y of [0, 30, 56, 100, 149, 150, 200, 301]) {
      expect(yOfRowPosition(rowPositionAt(y, m), m)).toBeCloseTo(y);
    }
  });

  it("scales the extra height with the zoom", () => {
    const zoomed = scaleMetrics(m, 2);
    expect(rowHeight(2, zoomed)).toBe(56 + 3 * 44);
    expect(rowHeight(2, unscaleMetrics(zoomed, 2))).toBeCloseTo(28 + 66);
  });
});
