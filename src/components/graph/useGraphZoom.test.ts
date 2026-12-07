import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { defineComponent, h, ref } from "vue";
import { ZOOM } from "@/lib/metro/metrics";
import { useGraphZoom } from "./useGraphZoom";

/** Mounts a component that uses the zoom with a fixed view: rows of 20 px, the middle at 200. */
function setup(start = 1) {
  const zoom = ref(start);
  let api!: ReturnType<typeof useGraphZoom>;
  const wrapper = mount(
    defineComponent({
      setup() {
        const scroller = ref<HTMLElement>();
        api = useGraphZoom({
          zoom: () => zoom.value,
          scroller,
          pointerPosition: (event) => ({ x: event.clientX, y: event.clientY }),
          centerY: () => 200,
          rowAtY: (y) => y / 20,
          onZoom: (next) => (zoom.value = next),
        });
        return () => h("div", { ref: scroller });
      },
    }),
  );
  return { zoom, api: () => api, wrapper };
}

describe("useGraphZoom", () => {
  it("keeps the zoom within its limits and says it in percent", () => {
    const { zoom, api } = setup();
    api().zoomTo(100);
    expect(zoom.value).toBe(ZOOM.max);
    api().zoomTo(0);
    expect(zoom.value).toBe(ZOOM.min);
    expect(api().zoomPercent.value).toBe(Math.round(ZOOM.min * 100));
  });

  it("remembers the row at the middle of the view, once", () => {
    const { api } = setup();
    api().zoomTo(1.5);
    expect(api().takeAnchor()).toEqual({ row: 10, y: 200 });
    expect(api().takeAnchor()).toBeNull();
  });

  it("keeps the first anchor while a zoom goes on", () => {
    const { api } = setup();
    api().zoomTo(1.2, { x: 0, y: 40 });
    api().zoomTo(1.4, { x: 0, y: 300 });
    expect(api().takeAnchor()).toEqual({ row: 2, y: 40 });
  });

  it("does nothing when the zoom does not change", () => {
    const { zoom, api } = setup(1);
    api().zoomTo(1);
    expect(zoom.value).toBe(1);
    expect(api().takeAnchor()).toBeNull();
  });

  it("zooms with Ctrl or Cmd and the wheel only, around the pointer", () => {
    const { zoom, api } = setup();
    api().onWheel(new WheelEvent("wheel", { deltaY: -40, clientX: 0, clientY: 100 }));
    expect(zoom.value).toBe(1);
    api().onWheel(
      new WheelEvent("wheel", { deltaY: -40, ctrlKey: true, clientX: 0, clientY: 100 }),
    );
    expect(zoom.value).toBeGreaterThan(1);
    expect(api().takeAnchor()).toEqual({ row: 5, y: 100 });
  });

  it("follows a trackpad pinch from the zoom it started at", () => {
    const { zoom, wrapper } = setup(1);
    const el = wrapper.element;
    el.dispatchEvent(new Event("gesturestart", { cancelable: true }));
    el.dispatchEvent(
      Object.assign(new Event("gesturechange", { cancelable: true }), {
        scale: 1.5,
        clientX: 0,
        clientY: 0,
      }),
    );
    expect(zoom.value).toBe(1.5);
    wrapper.unmount();
  });
});
