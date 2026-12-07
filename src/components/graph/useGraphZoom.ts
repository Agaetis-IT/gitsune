import { computed, onBeforeUnmount, onMounted, type Ref } from "vue";
import { clampZoom } from "@/lib/metro/metrics";

/** How much the buttons of the zoom bar change the zoom. */
export const ZOOM_STEP = 0.1;

/** A pinch on a trackpad reaches WebKit (macOS) as gesture events, not as a wheel with Ctrl. */
interface PinchEvent extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}

/**
 * The zoom of the graph: Ctrl/Cmd + wheel, a trackpad pinch and the zoom bar. The commit under
 * the pointer (or at the middle of the view) is remembered when a zoom starts, so the component
 * can keep it in place once the rows have their new size (`takeAnchor`).
 */
export function useGraphZoom(options: {
  zoom: () => number;
  scroller: Ref<HTMLElement | undefined>;
  /** A position in the window, relative to the scroller; `null` outside it. */
  pointerPosition: (event: { clientX: number; clientY: number }) => { x: number; y: number } | null;
  /** The middle of the view, where a zoom from the bar is centred. */
  centerY: () => number;
  /** The row (fractional) at a height of the view. */
  rowAtY: (y: number) => number;
  onZoom: (zoom: number) => void;
}) {
  /** The commit under the pointer when a zoom starts, kept under it while the picture grows. */
  let anchor: { row: number; y: number } | null = null;

  /** Sets the zoom, keeping the commit at the middle of the view (or under `at`) in place. */
  function zoomTo(value: number, at?: { x: number; y: number }) {
    const next = clampZoom(value);
    if (next === options.zoom()) return;
    const y = at?.y ?? options.centerY();
    anchor ??= { row: options.rowAtY(y), y };
    options.onZoom(next);
  }

  /** The anchor of the zoom that just happened, once (`null` for any other change of size). */
  function takeAnchor() {
    const taken = anchor;
    anchor = null;
    return taken;
  }

  function onWheel(event: WheelEvent) {
    // Ctrl/Cmd + wheel (or trackpad pinch) zooms the graph, around the pointer.
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    // A wheel click is a big delta, a pinch a small one: both give a smooth change.
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    zoomTo(
      options.zoom() * Math.exp(-Math.max(-60, Math.min(60, delta)) * 0.01),
      options.pointerPosition(event) ?? undefined,
    );
  }

  let pinchFrom = 1;
  function onPinchStart(event: Event) {
    event.preventDefault();
    pinchFrom = options.zoom();
  }
  function onPinchEnd(event: Event) {
    event.preventDefault();
  }
  function onPinch(event: Event) {
    event.preventDefault();
    const pinch = event as PinchEvent;
    zoomTo(pinchFrom * pinch.scale, options.pointerPosition(pinch) ?? undefined);
  }

  onMounted(() => {
    const el = options.scroller.value;
    el?.addEventListener("gesturestart", onPinchStart);
    el?.addEventListener("gesturechange", onPinch);
    el?.addEventListener("gestureend", onPinchEnd);
  });

  onBeforeUnmount(() => {
    const el = options.scroller.value;
    el?.removeEventListener("gesturestart", onPinchStart);
    el?.removeEventListener("gesturechange", onPinch);
    el?.removeEventListener("gestureend", onPinchEnd);
  });

  const zoomPercent = computed(() => Math.round(options.zoom() * 100));

  return { zoomTo, takeAnchor, onWheel, zoomPercent };
}
