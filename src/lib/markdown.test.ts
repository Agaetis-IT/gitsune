import { describe, expect, it } from "vitest";
import { linkTarget, renderMarkdown } from "./markdown";

describe("renderMarkdown", () => {
  it("renders headings, lists, emphasis, code and links", () => {
    const html = renderMarkdown(
      "## New\n\n- **Bold** item with `code`\n- [Docs](https://example.com/docs)\n",
    );
    expect(html).toContain("<h2>New</h2>");
    expect(html).toContain("<li><strong>Bold</strong> item with <code>code</code></li>");
    expect(html).toContain('<a href="https://example.com/docs">Docs</a>');
  });

  it("renders tables and fenced code", () => {
    const html = renderMarkdown("| A | B |\n|---|---|\n| 1 | 2 |\n\n```\nxattr -dr x\n```\n");
    expect(html).toContain("<table>");
    expect(html).toContain("<pre><code>");
  });

  it("does not render raw html or scripts", () => {
    const html = renderMarkdown('Hi <script>alert(1)</script> <img src=x onerror="alert(1)">');
    const dom = document.createElement("div");
    dom.innerHTML = html;
    expect(dom.querySelector("script, img")).toBeNull();
    expect(dom.querySelector("[onerror]")).toBeNull();
    expect(dom.textContent).toContain("<script>alert(1)</script>");
  });

  it("drops links that are not https", () => {
    const html = renderMarkdown(
      "[a](javascript:alert(1)) [b](http://example.com) [c](file:///etc)",
    );
    expect(html).not.toMatch(/href=/);
  });

  it("drops images", () => {
    expect(renderMarkdown("![x](https://example.com/x.png)")).not.toContain("<img");
  });

  it("returns nothing for empty notes", () => {
    expect(renderMarkdown("")).toBe("");
  });
});

describe("linkTarget", () => {
  function anchor(href: string): Element {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = `<a href="${href}"><strong>text</strong></a>`;
    return wrapper.querySelector("strong")!;
  }

  it("gives the https address of the link around the target", () => {
    expect(linkTarget(anchor("https://example.com/a"))).toBe("https://example.com/a");
  });

  it("gives nothing for other schemes or for no link", () => {
    expect(linkTarget(anchor("http://example.com"))).toBeNull();
    expect(linkTarget(anchor("javascript:alert(1)"))).toBeNull();
    expect(linkTarget(document.createElement("p"))).toBeNull();
    expect(linkTarget(null)).toBeNull();
  });
});
