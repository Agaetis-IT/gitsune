import {
  type CommitDetail,
  type FileHistoryEntry,
  type FileChange,
  type FileDiff,
  type GraphRow,
} from "@/lib/api";
import { type RepoTab, message } from "./types";
import type { WorkspaceContext } from "./context";

/** The selected commit: its details, comparisons, the history of a file and the open diff. */
export function createSelection(ctx: WorkspaceContext) {
  const { backend, ws } = ctx;

  /** Who wrote each line of a file, as of a commit (`null`: the working tree). */
  const blame = (tab: RepoTab, commit: string | null, path: string) =>
    backend.blame(tab.id, commit, path);

  /** The row of a commit in the graph, `null` when it is not drawn. */
  async function locateCommit(tab: RepoTab, id: string): Promise<number | null> {
    const found = await backend.locate(tab.id, [id]).catch(() => [null]);
    return found[0] ?? null;
  }

  function clearSelection(tab: RepoTab): void {
    tab.selected = null;
    tab.selectedCommit = null;
    tab.compareBase = null;
    tab.compareWorktree = false;
    tab.detail = null;
    tab.detailLoading = false;
    tab.detailError = "";
    tab.detailRequest++;
    tab.openFile = null;
  }

  async function loadDetail(tab: RepoTab, commitId: string): Promise<void> {
    const request = ++tab.detailRequest;
    tab.detail = null;
    tab.detailLoading = true;
    tab.detailError = "";
    try {
      const base = tab.compareBase;
      let detail: CommitDetail;
      if (tab.compareWorktree) {
        // The commit itself for the header, the files as they differ from the working tree.
        const [commit, files] = await Promise.all([
          backend.commitDetail(tab.id, commitId),
          backend.worktreeCompareFiles(tab.id, commitId),
        ]);
        detail = { ...commit, files, filesTruncated: false };
      } else if (base) {
        detail = await backend.compareDetail(tab.id, base.id, commitId);
      } else {
        detail = await backend.commitDetail(tab.id, commitId);
      }
      if (request === tab.detailRequest) tab.detail = detail;
    } catch (error) {
      if (request === tab.detailRequest) tab.detailError = message(error);
    } finally {
      if (request === tab.detailRequest) tab.detailLoading = false;
    }
  }

  /**
   * Selects a row. The commit may arrive in a second call once its row is loaded; the details
   * (message, files) are then fetched. Selecting another commit closes the open diff.
   */
  function select(tab: RepoTab, row: number | null, commit: GraphRow | null = null): void {
    if (row === null) return clearSelection(tab);
    tab.wip = false;
    tab.workDiff = null;
    if (row !== tab.selected) {
      clearSelection(tab);
      tab.selected = row;
    }
    if (commit && tab.selectedCommit?.id !== commit.id) {
      tab.selectedCommit = commit;
      void loadDetail(tab, commit.id);
    }
    if (commit && tab.pendingFile) {
      // Only for the commit it was asked with; selecting another one forgets it.
      if (tab.pendingFile.commitId === commit.id) tab.openFile = tab.pendingFile.file;
      tab.pendingFile = null;
    }
  }

  /**
   * Compares the selected commit with another one: the older of the two (lower in the graph) is
   * the old side, so
   * the files listed are what changed from the older to the newer. Without a selected commit,
   * or with the same one, the row is simply selected.
   */
  function compare(tab: RepoTab, commit: GraphRow): void {
    const current = tab.selectedCommit;
    if (!current || current.id === commit.id) return select(tab, commit.row, commit);
    compareRows(tab, current, commit);
  }

  /** Compares two commits, the older one as the old side. */
  function compareRows(tab: RepoTab, first: GraphRow, second: GraphRow): void {
    // The graph is in topological order, newest first: the higher row is the older commit. (The
    // author time is not reliable: a rebased commit keeps its old date.)
    const [base, target] = second.row > first.row ? [second, first] : [first, second];
    tab.wip = false;
    tab.workDiff = null;
    clearSelection(tab);
    tab.selected = target.row;
    tab.selectedCommit = target;
    tab.compareBase = base;
    void loadDetail(tab, target.id);
  }

  /** The row of each commit in the current graph, `null` when one is not in it. */
  async function rowsOf(tab: RepoTab, ids: string[]): Promise<Array<GraphRow | null>> {
    const source = tab.source;
    if (!source) return ids.map(() => null);
    const found = await backend.locate(tab.id, ids);
    return Promise.all(
      found.map(async (row, index) => {
        if (row === null) return null;
        const data = (await source.fetchPage(row, 1)).rows[0];
        return data?.id === ids[index] ? data : null;
      }),
    );
  }

  /** Compares two commits given by id (from a branch label, for example). */
  async function compareIds(tab: RepoTab, firstId: string, secondId: string): Promise<void> {
    if (firstId === secondId) {
      ws.notify("info", "Both point at the same commit: there is nothing to compare.");
      return;
    }
    const [first, second] = await rowsOf(tab, [firstId, secondId]);
    if (!first || !second) {
      ws.notify("error", "One of the commits is not in the graph (a hidden branch?).");
      return;
    }
    compareRows(tab, first, second);
  }

  /**
   * The working tree changed while a commit is compared with it: the list of files is read again
   * (without clearing it), and the open diff reloads, or closes when its file is no longer listed.
   */
  async function reloadWorktreeCompare(tab: RepoTab): Promise<void> {
    const commit = tab.selectedCommit;
    if (!tab.compareWorktree || !commit) return;
    const request = tab.detailRequest;
    try {
      const files = await backend.worktreeCompareFiles(tab.id, commit.id);
      if (request !== tab.detailRequest || !tab.compareWorktree || !tab.detail) return;
      tab.detail = { ...tab.detail, files };
      const open = tab.openFile;
      if (open && !files.some((file) => file.path === open.path)) tab.openFile = null;
      else if (open) tab.compareVersion++;
    } catch {
      // The next change tries again.
    }
  }

  /** Compares a commit with the working tree: what changed since that commit, staged or not. */
  function compareWithWorktree(tab: RepoTab, commit: GraphRow): void {
    tab.wip = false;
    tab.workDiff = null;
    clearSelection(tab);
    tab.selected = commit.row;
    tab.selectedCommit = commit;
    tab.compareWorktree = true;
    void loadDetail(tab, commit.id);
  }

  /** Opens the panel with the commits that changed `path`. */
  async function openFileHistory(tab: RepoTab, path: string): Promise<void> {
    tab.fileHistory = { path, entries: [], truncated: false, loading: true, error: "" };
    try {
      const history = await backend.fileHistory(tab.id, path);
      if (tab.fileHistory?.path !== path) return;
      tab.fileHistory = { ...tab.fileHistory, ...history, loading: false };
    } catch (error) {
      if (tab.fileHistory?.path === path) {
        tab.fileHistory = { ...tab.fileHistory, loading: false, error: message(error) };
      }
    }
  }

  const closeFileHistory = (tab: RepoTab): void => {
    tab.fileHistory = null;
  };

  /**
   * Remembers to open the diff of a file of the history once its commit is selected (the
   * graph selects it when it is revealed).
   */
  function openFileAt(tab: RepoTab, entry: FileHistoryEntry): void {
    const file: FileChange = {
      path: entry.path,
      oldPath: entry.oldPath,
      status: entry.status,
      additions: null,
      deletions: null,
      binary: false,
    };
    // The diff of the commit alone, not of a comparison it may be part of.
    if (tab.compareBase || tab.compareWorktree) endCompare(tab);
    tab.pendingFile = { commitId: entry.id, file };
  }

  /** Leaves the comparison and shows the commit alone again. */
  function endCompare(tab: RepoTab): void {
    const target = tab.selectedCommit;
    if ((tab.compareBase || tab.compareWorktree) && target) {
      tab.compareBase = null;
      tab.compareWorktree = false;
      tab.openFile = null;
      void loadDetail(tab, target.id);
    }
  }

  const openFile = (tab: RepoTab, file: FileChange | null): void => {
    tab.openFile = file;
  };

  /** Diff of the open file of the selected commit. */
  function fileDiff(tab: RepoTab, force = false): Promise<FileDiff> {
    if (!tab.selectedCommit || !tab.openFile) return Promise.reject(new Error("no file selected"));
    if (tab.compareWorktree) {
      return backend.worktreeCompareDiff(tab.id, tab.selectedCommit.id, tab.openFile, force);
    }
    if (tab.compareBase) {
      return backend.compareFileDiff(
        tab.id,
        tab.compareBase.id,
        tab.selectedCommit.id,
        tab.openFile,
        force,
      );
    }
    return backend.fileDiff(tab.id, tab.selectedCommit.id, tab.openFile, force);
  }

  return {
    clearSelection,
    loadDetail,
    select,
    compare,
    compareRows,
    rowsOf,
    compareIds,
    reloadWorktreeCompare,
    compareWithWorktree,
    openFileHistory,
    closeFileHistory,
    openFileAt,
    endCompare,
    openFile,
    fileDiff,
    locateCommit,
    blame,
  };
}
