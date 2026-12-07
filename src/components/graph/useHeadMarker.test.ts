import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref, toRaw } from "vue";
import type { HeadMarker } from "@/lib/metro/draw";
import { useHeadMarker } from "./useHeadMarker";

const head = (target: string) => [
  { isHead: true, fullName: "refs/heads/main", target },
  { isHead: false, fullName: "refs/heads/feature/x", target: "b".repeat(40) },
];

function setup() {
  const hoverRow = ref<number | null>(null);
  const headRow = ref<number | null>(0);
  const refs = ref(head("a".repeat(40)));
  let api!: ReturnType<typeof useHeadMarker>;
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useHeadMarker({ hoverRow, headRow: () => headRow.value, refs: () => refs.value });
        return () => h("div");
      },
    }),
  );
  return { hoverRow, headRow, refs, api: () => api, wrapper };
}

const marker = (x: number): HeadMarker => ({ x, y: 10, color: "#f00", alpha: 1, rail: null });

describe("useHeadMarker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is idle, and quicker while the pointer is on the row of HEAD", async () => {
    const { hoverRow, api } = setup();
    expect(api().headState.value).toBe("idle");
    hoverRow.value = 0;
    expect(api().headState.value).toBe("hover");
    hoverRow.value = 3;
    expect(api().headState.value).toBe("idle");
  });

  it("plays the change when HEAD moves, then goes back to rest", async () => {
    const { refs, api } = setup();
    refs.value = head("c".repeat(40));
    await nextTick();
    expect(api().headState.value).toBe("change");
    expect(api().headChange.value).toBe(1);
    vi.advanceTimersByTime(4400);
    expect(api().headState.value).toBe("idle");
  });

  it("keeps the same marker when nothing about it changed", () => {
    const { api } = setup();
    const first = marker(5);
    api().setHeadMarker(first);
    api().setHeadMarker(marker(5));
    expect(toRaw(api().headMarker.value)).toBe(first);
    api().setHeadMarker(marker(6));
    expect(api().headMarker.value?.x).toBe(6);
  });
});
