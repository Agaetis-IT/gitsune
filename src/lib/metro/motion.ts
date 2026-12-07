/** Small helpers for the animations of the graph. */

/** Whether the system asks for less motion (then the graph does not animate). */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

export const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
export const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;

/**
 * Runs `onFrame` with the progress (0 to 1) of an animation on every frame, then `onDone`.
 * Returns a function that stops it (without calling `onDone`).
 */
export function animate(
  duration: number,
  onFrame: (progress: number) => void,
  onDone?: () => void,
): () => void {
  let frame = 0;
  let start: number | null = null;
  const step = (now: number) => {
    start ??= now;
    const progress = Math.min(1, (now - start) / duration);
    onFrame(progress);
    if (progress < 1) frame = requestAnimationFrame(step);
    else {
      frame = 0;
      onDone?.();
    }
  };
  frame = requestAnimationFrame(step);
  return () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
}

/**
 * How many rows were added above the commit that was at the top of the graph: its new row, if
 * it is found among the first `limit` rows, else `null` (too many, or the commit is gone).
 */
export function rowsAddedAbove(
  topId: string,
  idAt: (row: number) => string | undefined,
  limit: number,
): number | null {
  for (let row = 0; row < limit; row++) {
    const id = idAt(row);
    if (id === undefined) return null;
    if (id === topId) return row;
  }
  return null;
}

/** Remote branches that point at another commit than before (by full name). */
export function movedRemoteRefs(
  before: ReadonlyArray<{ fullName: string; kind: string; target: string }>,
  after: ReadonlyArray<{ fullName: string; kind: string; target: string }>,
): string[] {
  const old = new Map(before.filter((r) => r.kind === "remote").map((r) => [r.fullName, r.target]));
  return after
    .filter((r) => r.kind === "remote" && old.has(r.fullName) && old.get(r.fullName) !== r.target)
    .map((r) => r.fullName);
}
