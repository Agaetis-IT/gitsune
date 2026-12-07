import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchMode } from "@/composables/useWorkspace";
import SearchBar from "./SearchBar.vue";

const props = (overrides: Partial<InstanceType<typeof SearchBar>["$props"]> = {}) => ({
  query: "",
  mode: "messages" as SearchMode,
  total: 0,
  current: -1,
  loading: false,
  error: "",
  ...overrides,
});

describe("SearchBar", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("searches the messages a moment after typing", async () => {
    const wrapper = mount(SearchBar, { props: props() });
    await wrapper.find("input").setValue("parser");
    expect(wrapper.emitted("search")).toBeUndefined();
    vi.advanceTimersByTime(200);
    expect(wrapper.emitted("search")).toEqual([["parser"]]);
  });

  it("searches the content only on Enter", async () => {
    const wrapper = mount(SearchBar, { props: props({ mode: "content" }) });
    const input = wrapper.find("input");
    await input.setValue("TODO");
    vi.advanceTimersByTime(1000);
    expect(wrapper.emitted("search")).toBeUndefined();
    await input.trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("search")).toEqual([["TODO"]]);
  });

  it("steps through the matches with Enter and Shift+Enter once searched", async () => {
    const wrapper = mount(SearchBar, { props: props({ query: "fix", total: 3, current: 0 }) });
    const input = wrapper.find("input");
    await input.trigger("keydown", { key: "Enter" });
    await input.trigger("keydown", { key: "Enter", shiftKey: true });
    expect(wrapper.emitted("step")).toEqual([[1], [-1]]);
  });

  it("says where the current match is, or that there is none", async () => {
    const wrapper = mount(SearchBar, { props: props({ query: "fix", total: 3, current: 1 }) });
    expect(wrapper.text()).toContain("2 of 3");
    await wrapper.setProps({ total: 0, current: -1 });
    expect(wrapper.text()).toContain("No results");
    await wrapper.setProps({ error: "bad regex" });
    expect(wrapper.text()).toContain("Search failed");
  });

  it("disables the arrows without matches", () => {
    const wrapper = mount(SearchBar, { props: props() });
    expect(wrapper.find('[aria-label="Next match"]').attributes("disabled")).toBeDefined();
    expect(wrapper.find('[aria-label="Previous match"]').attributes("disabled")).toBeDefined();
  });

  it("changes the mode with the text typed so far", async () => {
    const wrapper = mount(SearchBar, { props: props() });
    await wrapper.find("input").setValue("lexer");
    const regex = wrapper.findAll('[aria-label="Search in"] button').find((b) => b.text() === ".*");
    await regex?.trigger("click");
    expect(wrapper.emitted("update:mode")).toEqual([["regex", "lexer"]]);
    // The pending search of the old mode is dropped.
    vi.advanceTimersByTime(500);
    expect(wrapper.emitted("search")).toBeUndefined();
  });

  it("clears and closes on Esc", async () => {
    const wrapper = mount(SearchBar, { props: props({ query: "fix" }) });
    await wrapper.find("input").trigger("keydown", { key: "Escape" });
    expect(wrapper.emitted("clear")).toHaveLength(1);
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect((wrapper.find("input").element as HTMLInputElement).value).toBe("");
  });
});
