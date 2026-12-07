import type { Ref } from "vue";
import { GRAPH_WIDTH_MIN, REFS_WIDTH, useGraphSettings } from "@/composables/useGraphSettings";

/** A divider of the header: between the labels and the lanes, or the lanes and the messages. */
export type ResizeHandle = "refs" | "graph";

/**
 * The dividers of the header of the graph: dragged, moved with the arrow keys, or reset with a
 * double click. The widths are settings (`useGraphSettings`), so they are kept.
 */
export function useColumnResize(options: {
  graphSettings: ReturnType<typeof useGraphSettings>;
  /** Left edge of the lane area (the width of the label column). */
  graphX: Ref<number>;
  /** Width of the lane area. */
  graphViewportW: Ref<number>;
  /** Width of the whole graph. */
  viewW: Ref<number>;
  /** Room kept for the commit message. */
  messageMinW: number;
}) {
  const { graphSettings, graphX, graphViewportW, viewW } = options;

  /** Drags the divider between two columns. */
  function startResize(handle: ResizeHandle, event: PointerEvent) {
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startRefs = graphX.value;
    const startGraph = graphViewportW.value;
    const move = (e: PointerEvent) => {
      const delta = e.clientX - startX;
      if (handle === "refs") {
        graphSettings.setRefsWidth(
          Math.min(startRefs + delta, viewW.value - options.messageMinW - GRAPH_WIDTH_MIN),
        );
      } else {
        graphSettings.setGraphWidth(startGraph + delta);
      }
    };
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
      target.removeEventListener("pointercancel", stop);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
    target.addEventListener("pointercancel", stop);
  }

  function resizeByKey(handle: ResizeHandle, event: KeyboardEvent) {
    const step = event.key === "ArrowLeft" ? -10 : event.key === "ArrowRight" ? 10 : 0;
    if (step === 0) return;
    event.preventDefault();
    if (handle === "refs") graphSettings.setRefsWidth(graphX.value + step);
    else graphSettings.setGraphWidth(graphViewportW.value + step);
  }

  /** Double click: the lane area fits the graph again (the labels go back to their usual width). */
  function resetResize(handle: ResizeHandle) {
    if (handle === "refs") graphSettings.setRefsWidth(REFS_WIDTH.initial);
    else graphSettings.setGraphWidth(null);
  }

  return { startResize, resizeByKey, resetResize };
}
