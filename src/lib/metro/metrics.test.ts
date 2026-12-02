import { describe, expect, it } from "vitest";
import { clampZoom, METRICS, scaleMetrics, unscaleMetrics, ZOOM } from "./metrics";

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
