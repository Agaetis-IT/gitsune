import type { StatusEntry } from "@/lib/api";
import { buildFileTree } from "@/lib/fileTree";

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

/**
 * Lays the files out in folders: folders first, then files, each in path order. A folder that
 * holds nothing but one folder is joined with it (`src/auth`), like editors do.
 */
export function buildTree(rows: readonly FileRow[], collapsed: ReadonlySet<string>): TreeRow[] {
  return buildFileTree(rows, collapsed).map((row) =>
    row.kind === "folder"
      ? { ...row, stage: stageOf(row.files) }
      : { kind: "file", row: row.item, name: row.name, depth: row.depth },
  );
}

/** Paths of every folder (joined chains included), to collapse them all at once. */
export const folderPaths = (rows: readonly FileRow[]): string[] =>
  buildTree(rows, new Set())
    .filter((row) => row.kind === "folder")
    .map((row) => row.path);
