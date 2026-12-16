/** A folder row of a tree of files: a folder, or a chain of folders that hold a single folder. */
export interface FolderRow<T> {
  kind: "folder";
  /** Full path, unique: `src/auth` for the chain `src` → `auth`. */
  path: string;
  /** What is shown: the chain, `src/auth`. */
  name: string;
  depth: number;
  collapsed: boolean;
  /** Every file below it, at any depth. */
  files: T[];
}

export type FileTreeRow<T> = FolderRow<T> | { kind: "file"; item: T; name: string; depth: number };

interface Node<T> {
  folders: Map<string, Node<T>>;
  files: T[];
}

const node = <T>(): Node<T> => ({ folders: new Map(), files: [] });

const byPath = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

function filesBelow<T>(current: Node<T>): T[] {
  return [...current.files, ...[...current.folders.values()].flatMap(filesBelow)];
}

/**
 * Lays files out in folders: folders first, then files, each in path order. A folder that holds
 * nothing but one folder is joined with it (`src/auth`), like editors do.
 */
export function buildFileTree<T extends { path: string }>(
  items: readonly T[],
  collapsed: ReadonlySet<string>,
): FileTreeRow<T>[] {
  const root = node<T>();
  for (const item of items) {
    let current = root;
    for (const part of item.path.split("/").slice(0, -1)) {
      let next = current.folders.get(part);
      if (!next) current.folders.set(part, (next = node<T>()));
      current = next;
    }
    current.files.push(item);
  }

  const out: FileTreeRow<T>[] = [];
  const walk = (current: Node<T>, prefix: string, depth: number) => {
    for (const first of [...current.folders.keys()].sort(byPath)) {
      let name = first;
      let child = current.folders.get(first) as Node<T>;
      while (child.files.length === 0 && child.folders.size === 1) {
        const [only] = child.folders.keys();
        name += `/${only}`;
        child = child.folders.get(only) as Node<T>;
      }
      const path = prefix + name;
      const isCollapsed = collapsed.has(path);
      out.push({
        kind: "folder",
        path,
        name,
        depth,
        collapsed: isCollapsed,
        files: filesBelow(child),
      });
      if (!isCollapsed) walk(child, `${path}/`, depth + 1);
    }
    for (const item of [...current.files].sort((a, b) => byPath(a.path, b.path))) {
      out.push({
        kind: "file",
        item,
        name: item.path.slice(item.path.lastIndexOf("/") + 1),
        depth,
      });
    }
  };
  walk(root, "", 0);
  return out;
}

/** Paths of every folder (joined chains included), to collapse them all at once. */
export const folderPathsOf = <T extends { path: string }>(items: readonly T[]): string[] =>
  buildFileTree(items, new Set())
    .filter((row) => row.kind === "folder")
    .map((row) => row.path);
