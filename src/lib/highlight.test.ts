import { describe, expect, it } from "vitest";
import type { DiffHunk } from "./api";
import {
  blockHighlighterFor,
  escapeHtml,
  highlighterFor,
  highlightHunks,
  languageForPath,
  splitHighlighted,
} from "./highlight";

describe("languageForPath", () => {
  it("recognises common extensions, in any case and in nested paths", () => {
    expect(languageForPath("src/app/main.ts")).toBe("typescript");
    expect(languageForPath("App.VUE")).toBe("xml");
    expect(languageForPath("Cargo.toml")).toBe("ini");
    expect(languageForPath("a/b/c.rs")).toBe("rust");
    expect(languageForPath("app/models/user.rb")).toBe("ruby");
    expect(languageForPath("lib/tasks/db.rake")).toBe("ruby");
    expect(languageForPath("Gemfile")).toBe("ruby");
    expect(languageForPath("docker/Dockerfile")).toBe("dockerfile");
  });

  it("returns null for unknown files, dotfiles and files without extension", () => {
    expect(languageForPath("LICENSE")).toBeNull();
    expect(languageForPath(".gitignore")).toBeNull();
    expect(languageForPath("data.unknownext")).toBeNull();
  });
});

describe("highlighterFor", () => {
  it("wraps tokens in spans and escapes the code", async () => {
    const highlight = await highlighterFor("a.ts");
    expect(highlight).not.toBeNull();
    const html = highlight?.('const x = "<b>";') ?? "";
    expect(html).toContain('<span class="hljs-keyword">const</span>');
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>");
  });

  it("highlights ruby", async () => {
    const highlight = await highlighterFor("user.rb");
    expect(highlight?.("def name; end")).toContain('<span class="hljs-keyword">def</span>');
  });

  it("returns null when the language is not known", async () => {
    expect(await highlighterFor("README")).toBeNull();
  });

  it("escapes plain text", () => {
    expect(escapeHtml("a < b && c > d")).toBe("a &lt; b &amp;&amp; c &gt; d");
  });
});

describe("splitHighlighted", () => {
  it("closes and reopens the spans that cross a line break", () => {
    expect(splitHighlighted('a <span class="c">/* x\ny */</span> b')).toEqual([
      'a <span class="c">/* x</span>',
      '<span class="c">y */</span> b',
    ]);
    expect(splitHighlighted("one\n\nthree")).toEqual(["one", "", "three"]);
  });
});

describe("blockHighlighterFor", () => {
  it("knows that the lines inside a block comment are a comment", async () => {
    const highlight = await blockHighlighterFor("a.ts");
    const [, middle] = highlight?.(["/* start", "const inside = 1;", "end */"]) ?? [];
    expect(middle).toContain("hljs-comment");
    expect(middle).not.toContain("hljs-keyword");
  });

  it("returns one line per line, escaped", async () => {
    const highlight = await blockHighlighterFor("a.rb");
    const lines = highlight?.(["x = <<~TXT", "  <b>", "TXT"]) ?? [];
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("&lt;b&gt;");
  });
});

describe("highlightHunks", () => {
  it("keys the old side by old line number and the new side by new line number", () => {
    const hunk: DiffHunk = {
      id: "h",
      header: "@@",
      lines: [
        { kind: "context", oldNo: 1, newNo: 1, text: "a", noEol: false },
        { kind: "delete", oldNo: 2, newNo: null, text: "b", noEol: false },
        { kind: "add", oldNo: null, newNo: 2, text: "c", noEol: false },
      ],
    } as DiffHunk;
    const html = highlightHunks([hunk], (lines) => lines.map((l) => `<${l}>`));
    expect(Object.fromEntries(html)).toEqual({ o1: "<a>", o2: "<b>", n1: "<a>", n2: "<c>" });
  });
});
