import { ref, onBeforeUnmount } from "vue";
import { animate } from "@/lib/metro/motion";

/** A picture of a label as it was, gliding to where the branch is now. */
export interface Ghost {
  id: number;
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
  dx: number;
  dy: number;
}

/**
 * The short animations of the graph: the ones that move the canvas itself (`run`, which draws a
 * frame with `render` at each step) and the layers over it (waves, flashes, pulses, gliding
 * labels, the glow of a lane). Everything still running stops when the component goes away.
 */
export function useCanvasEffects(render: () => void) {
  const stoppers = new Set<() => void>();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  /** Runs `run` after `ms`, unless the component is gone by then. */
  function later(ms: number, run: () => void) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
  }

  /** Animates the canvas for `duration` ms: `onFrame` gets the progress (0 to 1), then it draws. */
  function run(duration: number, onFrame: (progress: number) => void): Promise<void> {
    return new Promise((resolve) => {
      const stop = animate(
        duration,
        (progress) => {
          onFrame(progress);
          render();
        },
        () => {
          stoppers.delete(stop);
          resolve();
        },
      );
      stoppers.add(stop);
    });
  }

  let effectId = 0;
  const nextEffectId = () => ++effectId;
  /** Waves sent by a station (new commit, merge, jump), by row. */
  const rings = ref<Array<{ id: number; row: number }>>([]);
  /** A row lit for a moment after a jump. */
  const flashes = ref<Array<{ id: number; row: number }>>([]);
  /** Labels pulsing because a remote branch in them moved, by full name of that branch. */
  const pulses = ref<Array<{ id: number; ref: string }>>([]);
  const ghosts = ref<Ghost[]>([]);
  /** The lane under the pointer, with a glow running along it once. */
  const glow = ref<{ id: number; lane: number } | null>(null);

  /** Adds an effect to a layer for `ms`. */
  function addEffect<T extends { id: number }>(
    list: { value: T[] },
    item: Omit<T, "id">,
    ms: number,
  ) {
    const id = nextEffectId();
    list.value = [...list.value, { ...item, id } as T];
    later(ms, () => (list.value = list.value.filter((e) => e.id !== id)));
  }

  /** A station sends a wave. */
  const ring = (row: number) => addEffect(rings, { row }, 3400);

  onBeforeUnmount(() => {
    for (const stop of stoppers) stop();
    for (const timer of timers) clearTimeout(timer);
  });

  return { later, run, nextEffectId, rings, flashes, pulses, ghosts, glow, addEffect, ring };
}
