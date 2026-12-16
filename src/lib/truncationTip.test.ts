import { describe, expect, it } from "vitest";
import { isMono, isTruncated, placeTip, tipTarget, tipText } from "./truncationTip";

function html(markup: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = markup;
  return root;
}

describe("the text of a bubble", () => {
  it("prefers data-tip, then the title, then the text", () => {
    const root = html(
      `<span id="a" data-tip="full/path" title="t">x</span><span id="b" title="t">x</span><span id="c"> a \n b </span>`,
    );
    expect(tipText(root.querySelector("#a") as HTMLElement)).toBe("full/path");
    expect(tipText(root.querySelector("#b") as HTMLElement)).toBe("t");
    expect(tipText(root.querySelector("#c") as HTMLElement)).toBe("a b");
  });

  it("finds the cut element around the pointer, and none for plain text", () => {
    const root = html(`<p class="truncate"><mark>hit</mark></p><p id="plain">x</p>`);
    expect(tipTarget(root.querySelector("mark"))).toBe(root.querySelector(".truncate"));
    expect(tipTarget(root.querySelector("#plain"))).toBeNull();
    expect(tipTarget(null)).toBeNull();
  });

  it("uses a monospace font inside font-mono", () => {
    const root = html(`<div class="font-mono"><span id="a">x</span></div><span id="b">y</span>`);
    expect(isMono(root.querySelector("#a") as HTMLElement)).toBe(true);
    expect(isMono(root.querySelector("#b") as HTMLElement)).toBe(false);
  });
});

describe("what counts as cut", () => {
  const sized = (scrollWidth: number, clientWidth: number) =>
    ({ scrollWidth, clientWidth }) as HTMLElement;

  it("compares the content with the box, ignoring a pixel of rounding", () => {
    expect(isTruncated(sized(300, 200))).toBe(true);
    expect(isTruncated(sized(200, 200))).toBe(false);
    expect(isTruncated(sized(201, 200))).toBe(false);
  });
});

describe("the place of a bubble", () => {
  const viewport = { width: 800, height: 600 };
  const size = { width: 200, height: 40 };

  it("goes under the element, at its left edge", () => {
    expect(placeTip({ left: 100, top: 100, bottom: 120 }, size, viewport)).toEqual({
      x: 100,
      y: 126,
    });
  });

  it("is moved back inside the window on the right", () => {
    expect(placeTip({ left: 750, top: 100, bottom: 120 }, size, viewport).x).toBe(592);
  });

  it("goes above the element when there is no room below", () => {
    expect(placeTip({ left: 10, top: 560, bottom: 580 }, size, viewport).y).toBe(514);
  });
});
