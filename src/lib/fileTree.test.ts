import { describe, expect, it } from "vitest";
import { buildFileTree, folderPathsOf } from "./fileTree";

const files = (...paths: string[]) => paths.map((path) => ({ path }));

const describeTree = (rows: ReturnType<typeof buildFileTree<{ path: string }>>) =>
  rows.map((r) =>
    r.kind === "folder"
      ? `${" ".repeat(r.depth)}[${r.name}${r.collapsed ? " +" : ""}] ${r.files.length}`
      : `${" ".repeat(r.depth)}${r.name}`,
  );

describe("the tree of files", () => {
  it("puts folders first, then files, in path order", () => {
    const rows = buildFileTree(files("b.ts", "src/a.ts", "README.md", "docs/x.md"), new Set());
    expect(describeTree(rows)).toEqual([
      "[docs] 1",
      " x.md",
      "[src] 1",
      " a.ts",
      "b.ts",
      "README.md",
    ]);
  });

  it("joins a folder that holds nothing but one folder", () => {
    const rows = buildFileTree(
      files("src/app/auth/login.ts", "src/app/auth/logout.ts", "src/app/ui/a.ts"),
      new Set(),
    );
    expect(describeTree(rows)).toEqual([
      "[src/app] 3",
      " [auth] 2",
      "  login.ts",
      "  logout.ts",
      " [ui] 1",
      "  a.ts",
    ]);
  });

  it("hides what is below a collapsed folder, named by its full path", () => {
    const rows = buildFileTree(files("src/app/a.ts", "z.ts"), new Set(["src/app"]));
    expect(describeTree(rows)).toEqual(["[src/app +] 1", "z.ts"]);
  });

  it("lists the paths of every folder, joined chains included", () => {
    expect(folderPathsOf(files("src/app/auth/a.ts", "src/app/ui/b.ts"))).toEqual([
      "src/app",
      "src/app/auth",
      "src/app/ui",
    ]);
  });
});
