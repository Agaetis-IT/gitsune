import { computed, onBeforeUnmount, ref, watch, type Ref } from "vue";
import type { RefInfo } from "@/lib/api";
import type { HeadMarker } from "@/lib/metro/draw";

/** Width of the bar at the start of the HEAD row (in unzoomed pixels): the waves stay off it. */
export const HEAD_BAR_W = 5;
/** How long the animation after a change of HEAD runs (two waves of 2.2 s). */
const HEAD_CHANGE_MS = 4400;

/**
 * The "you are here" dot of the HEAD label, drawn over the canvas: a wave at rest, a quicker one
 * while the pointer is on the row of HEAD, and a train to the station when HEAD changes.
 */
export function useHeadMarker(options: {
  hoverRow: Ref<number | null>;
  headRow: () => number | null;
  refs: () => readonly Pick<RefInfo, "isHead" | "fullName" | "target">[];
}) {
  /** The dot as last drawn. */
  const headMarker = ref<HeadMarker | null>(null);
  /** Bumped when HEAD changes, to start the animation of the change again. */
  const headChange = ref(0);
  let headChangeTimer: ReturnType<typeof setTimeout> | undefined;

  const headState = computed(() => {
    if (headChange.value > 0) return "change";
    const hover = options.hoverRow.value;
    return hover !== null && hover === options.headRow() ? "hover" : "idle";
  });

  /** Keeps the dot drawn last, only replacing it when it moved or changed. */
  function setHeadMarker(next: HeadMarker | null) {
    const now = headMarker.value;
    const same =
      now === next ||
      (now &&
        next &&
        now.x === next.x &&
        now.y === next.y &&
        now.color === next.color &&
        now.alpha === next.alpha &&
        now.rail?.from === next.rail?.from &&
        now.rail?.to === next.rail?.to);
    if (!same) headMarker.value = next;
  }

  /** The branch HEAD is on and the commit it points at: a change of either is a change of HEAD. */
  const headKey = computed(() => {
    const head = options.refs().find((ref) => ref.isHead);
    return head ? `${head.fullName}@${head.target}` : null;
  });

  watch(headKey, (next, previous) => {
    if (next === null || previous === null) return;
    clearTimeout(headChangeTimer);
    headChange.value++;
    headChangeTimer = setTimeout(() => (headChange.value = 0), HEAD_CHANGE_MS);
  });

  onBeforeUnmount(() => clearTimeout(headChangeTimer));

  return { headMarker, headChange, headState, setHeadMarker };
}
