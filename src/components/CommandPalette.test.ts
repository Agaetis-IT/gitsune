import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { PaletteEntry } from "@/lib/commandPalette";
import CommandPalette from "./CommandPalette.vue";

const ENTRIES: PaletteEntry[] = [
  { id: "fetch", path: "Repository › Fetch", accelerator: "CmdOrCtrl+Shift+F" },
  { id: "checkout:feature/x", path: "Branch › Check Out › feature/x" },
  { id: "checkout:main", path: "Branch › Check Out › main" },
  { id: "search", path: "View › Search the Commits" },
];

const mountPalette = (recent: string[] = []) =>
  mount(CommandPalette, { props: { entries: ENTRIES, recent }, attachTo: document.body });

const paths = (wrapper: ReturnType<typeof mountPalette>) =>
  wrapper.findAll('[role="option"]').map((option) => option.text());

describe("CommandPalette", () => {
  it("focuses the field and lists every entry, the recent ones first", () => {
    const wrapper = mountPalette(["search"]);
    expect(document.activeElement).toBe(wrapper.find("input").element);
    expect(paths(wrapper)[0]).toContain("View › Search the Commits");
    expect(paths(wrapper)).toHaveLength(ENTRIES.length);
    wrapper.unmount();
  });

  it("filters fuzzily on the whole path and runs the best match on Enter", async () => {
    const wrapper = mountPalette();
    await wrapper.find("input").setValue("ck fe");
    expect(paths(wrapper)[0]).toContain("Branch › Check Out › feature/x");
    await wrapper.find('[role="dialog"]').trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("run")).toEqual([["checkout:feature/x"]]);
    wrapper.unmount();
  });

  it("moves the selection with the arrows, wrapping around", async () => {
    const wrapper = mountPalette();
    const dialog = wrapper.find('[role="dialog"]');
    await dialog.trigger("keydown", { key: "ArrowUp" });
    const options = wrapper.findAll('[role="option"]');
    expect(options[options.length - 1].attributes("aria-selected")).toBe("true");
    await dialog.trigger("keydown", { key: "ArrowDown" });
    expect(wrapper.findAll('[role="option"]')[0].attributes("aria-selected")).toBe("true");
    wrapper.unmount();
  });

  it("says when nothing matches, and runs nothing on Enter", async () => {
    const wrapper = mountPalette();
    await wrapper.find("input").setValue("zzzz");
    expect(wrapper.text()).toContain("No command matches “zzzz”.");
    await wrapper.find('[role="dialog"]').trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("run")).toBeUndefined();
    wrapper.unmount();
  });

  it("closes on Esc and on a click outside the box", async () => {
    const wrapper = mountPalette();
    await wrapper.find('[role="dialog"]').trigger("keydown", { key: "Escape" });
    await wrapper.trigger("pointerdown");
    expect(wrapper.emitted("close")).toHaveLength(2);
    wrapper.unmount();
  });

  it("runs an entry that is clicked", async () => {
    const wrapper = mountPalette();
    await wrapper.findAll('[role="option"]')[1].trigger("click");
    expect(wrapper.emitted("run")?.[0]).toHaveLength(1);
    wrapper.unmount();
  });
});
