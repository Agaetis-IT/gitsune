import type { StatusEntry } from "@/lib/api";

/** Whether a file goes into the next commit: all of it, some of it (some hunks) or none. */
export type StageState = "staged" | "partial" | "unstaged";

/** A file of the working tree, with both of its sides: git lists it twice when it is partly staged. */
export interface FileRow {
  path: string;
  /** What the diff shows by default: the unstaged side, or the staged one when that is all there is. */
  entry: StatusEntry;
  staged: StatusEntry | null;
  unstaged: StatusEntry | null;
  stage: StageState;
}

const byPath = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** One row per path out of the staged and unstaged lists, in path order. */
export function mergeStatus(staged: readonly StatusEntry[], unstaged: readonly StatusEntry[]) {
  const rows = new Map<string, FileRow>();
  for (const entry of staged) {
    rows.set(entry.path, {
      path: entry.path,
      entry,
      staged: entry,
      unstaged: null,
      stage: "staged",
    });
  }
  for (const entry of unstaged) {
    const known = rows.get(entry.path);
    if (known) {
      known.unstaged = entry;
      known.entry = entry;
      known.stage = "partial";
    } else {
      rows.set(entry.path, {
        path: entry.path,
        entry,
        staged: null,
        unstaged: entry,
        stage: "unstaged",
      });
    }
  }
  return [...rows.values()].sort((a, b) => byPath(a.path, b.path));
}

/** `staged` when every file is, `unstaged` when none is, `partial` otherwise (or for a partial file). */
export function stageOf(rows: readonly FileRow[]): StageState {
  if (rows.length > 0 && rows.every((row) => row.stage === "staged")) return "staged";
  if (rows.every((row) => row.stage === "unstaged")) return "unstaged";
  return "partial";
}

/** A row of the tree: a folder (or a chain of folders with a single child) or a file in it. */
export type TreeRow =
  | {
      kind: "folder";
      /** Full path, unique: `src/auth` for the chain `src` → `auth`. */
      path: string;
      /** What is shown: the chain, `src/auth`. */
      name: string;
      depth: number;
      collapsed: boolean;
      /** Every file below it, at any depth. */
      files: FileRow[];
      stage: StageState;
    }
  | { kind: "file"; row: FileRow; name: string; depth: number };

interface Node {
  folders: Map<string, Node>;
  files: FileRow[];
}

const node = (): Node => ({ folders: new Map(), files: [] });

function filesBelow(current: Node): FileRow[] {
  return [...current.files, ...[...current.folders.values()].flatMap(filesBelow)];
}

/**
 * Lays the files out in folders: folders first, then files, each in path order. A folder that
 * holds nothing but one folder is joined with it (`src/auth`), like editors do.
 */
export function buildTree(rows: readonly FileRow[], collapsed: ReadonlySet<string>): TreeRow[] {
  const root = node();
  for (const row of rows) {
    const parts = row.path.split("/");
    let current = root;
    for (const part of parts.slice(0, -1)) {
      let next = current.folders.get(part);
      if (!next) current.folders.set(part, (next = node()));
      current = next;
    }
    current.files.push(row);
  }

  const out: TreeRow[] = [];
  const walk = (current: Node, prefix: string, depth: number) => {
    const names = [...current.folders.keys()].sort(byPath);
    for (const first of names) {
      let name = first;
      let child = current.folders.get(first) as Node;
      while (child.files.length === 0 && child.folders.size === 1) {
        const [only] = child.folders.keys();
        name += `/${only}`;
        child = child.folders.get(only) as Node;
      }
      const path = prefix + name;
      const files = filesBelow(child);
      const isCollapsed = collapsed.has(path);
      out.push({
        kind: "folder",
        path,
        name,
        depth,
        collapsed: isCollapsed,
        files,
        stage: stageOf(files),
      });
      if (!isCollapsed) walk(child, `${path}/`, depth + 1);
    }
    for (const row of [...current.files].sort((a, b) => byPath(a.path, b.path))) {
      out.push({ kind: "file", row, name: row.path.slice(row.path.lastIndexOf("/") + 1), depth });
    }
  };
  walk(root, "", 0);
  return out;
}

/** Paths of every folder (joined chains included), to collapse them all at once. */
export const folderPaths = (rows: readonly FileRow[]): string[] =>
  buildTree(rows, new Set())
    .filter((row) => row.kind === "folder")
    .map((row) => row.path);
