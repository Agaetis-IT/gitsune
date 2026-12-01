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
