import { describe, expect, it } from "vitest";
import { ignoreChoices } from "./gitignore";

describe("ignoreChoices", () => {
  it("offers the file, its extension and its folder", () => {
    expect(ignoreChoices("logs/today.log").map((c) => c.pattern)).toEqual([
      "/logs/today.log",
      "*.log",
      "/logs/",
    ]);
  });

  it("offers only what makes sense for a file at the root without extension", () => {
    expect(ignoreChoices("Makefile.local").map((c) => c.pattern)).toEqual([
      "/Makefile.local",
      "*.local",
    ]);
    expect(ignoreChoices("TODO").map((c) => c.pattern)).toEqual(["/TODO"]);
    expect(ignoreChoices(".env").map((c) => c.pattern)).toEqual(["/.env"]);
  });
});

describe("escaping", () => {
  it("escapes glob characters so the pattern matches only the file", () => {
    expect(ignoreChoices("data/report[1].txt")[0].pattern).toBe("/data/report\\[1\\].txt");
    expect(ignoreChoices("why?.md")[0].pattern).toBe("/why\\?.md");
    expect(ignoreChoices("!important")[0].pattern).toBe("/\\!important");
    expect(ignoreChoices("trailing ")[0].pattern).toBe("/trailing\\ ");
  });

  it("offers an untracked folder as itself, once", () => {
    expect(ignoreChoices("build/")).toEqual([
      { pattern: "/build/", label: "Ignore the folder build/" },
    ]);
    expect(ignoreChoices("a/b/").map((c) => c.pattern)).toEqual(["/a/b/"]);
  });
});
