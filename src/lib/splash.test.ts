import { describe, expect, it, vi } from "vitest";
import { leave } from "./splash";

describe("leave", () => {
  it("starts the fade and resolves when the transition ends", async () => {
    const element = document.createElement("div");
    const done = leave(element, 10_000);
    expect(element.classList.contains("splash-leaving")).toBe(true);
    element.dispatchEvent(new Event("transitionend"));
    await expect(done).resolves.toBeUndefined();
  });

  it("resolves after the timeout when no transition runs", async () => {
    vi.useFakeTimers();
    const done = leave(document.createElement("div"), 300);
    vi.advanceTimersByTime(300);
    await expect(done).resolves.toBeUndefined();
    vi.useRealTimers();
  });
});
