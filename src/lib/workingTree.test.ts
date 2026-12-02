import { describe, expect, it } from "vitest";
import type { StatusEntry } from "@/lib/api";
import { buildTree, folderPaths, mergeStatus, stageOf } from "./workingTree";

const entry = (path: string, state: StatusEntry["state"] = "modified"): StatusEntry => ({
  path,
  oldPath: null,
  state,
  submodule: false,
});

const describeTree = (rows: ReturnType<typeof buildTree>) =>
  rows.map((r) =>
    r.kind === "folder"
      ? `${" ".repeat(r.depth)}[${r.name}${r.collapsed ? " +" : ""}] ${r.files.length} ${r.stage}`
      : `${" ".repeat(r.depth)}${r.name} ${r.row.stage}`,
  );

describe("merging the staged and unstaged lists", () => {
  const rows = mergeStatus(
    [entry("b.ts"), entry("a/x.ts", "added")],
    [entry("b.ts"), entry("c.ts", "untracked")],
  );

  it("makes one row per path, in path order", () => {
    expect(rows.map((r) => r.path)).toEqual(["a/x.ts", "b.ts", "c.ts"]);
  });

  it("tells staged, partial and unstaged files apart", () => {
    expect(rows.map((r) => r.stage)).toEqual(["staged", "partial", "unstaged"]);
  });

  it("keeps both sides of a partial file and shows the unstaged one by default", () => {
    const partial = rows[1];
    expect(partial.staged).not.toBeNull();
    expect(partial.unstaged).not.toBeNull();
    expect(partial.entry).toBe(partial.unstaged);
  });

  it("shows the staged side of a file that is only staged", () => {
    expect(rows[0].entry).toBe(rows[0].staged);
  });
});

describe("the state of a group of files", () => {
  const rows = mergeStatus([entry("a")], [entry("b"), entry("c")]);

  it("is staged only when everything is", () => {
    expect(stageOf([rows[0]])).toBe("staged");
    expect(stageOf(rows)).toBe("partial");
  });

  it("is unstaged when nothing is staged", () => {
    expect(stageOf([rows[1], rows[2]])).toBe("unstaged");
  });

  it("is partial for a partly staged file", () => {
    const [partial] = mergeStatus([entry("a")], [entry("a")]);
    expect(stageOf([partial])).toBe("partial");
  });
});

describe("the tree of files", () => {
  const rows = mergeStatus(
    [entry("src/auth/exchange.ts")],
    [
      entry("src/auth/providers.ts"),
      entry("src/ui/Header.vue"),
      entry("docs/oauth.md"),
      entry("package.json"),
    ],
  );

  it("puts folders first, joins single-child chains and files last", () => {
    expect(describeTree(buildTree(rows, new Set()))).toEqual([
      "[docs] 1 unstaged",
      " oauth.md unstaged",
      "[src] 3 partial",
      " [auth] 2 partial",
      "  exchange.ts staged",
      "  providers.ts unstaged",
      " [ui] 1 unstaged",
      "  Header.vue unstaged",
      "package.json unstaged",
    ]);
  });

  it("joins a folder with its only child folder", () => {
    const deep = mergeStatus([], [entry("a/b/c/file.ts"), entry("a/b/c/other.ts")]);
    expect(describeTree(buildTree(deep, new Set()))).toEqual([
      "[a/b/c] 2 unstaged",
      " file.ts unstaged",
      " other.ts unstaged",
    ]);
  });

  it("hides what is in a collapsed folder", () => {
    expect(describeTree(buildTree(rows, new Set(["src"])))).toEqual([
      "[docs] 1 unstaged",
      " oauth.md unstaged",
      "[src +] 3 partial",
      "package.json unstaged",
    ]);
  });

  it("lists every folder to collapse them all", () => {
    expect(folderPaths(rows)).toEqual(["docs", "src", "src/auth", "src/ui"]);
  });
});
