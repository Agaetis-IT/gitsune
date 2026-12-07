import { type Area, type FileDiff, type StatusEntry, type WorkingStatus } from "@/lib/api";
import { type RepoTab } from "./types";
import type { WorkspaceContext } from "./context";

/** The working tree: status, staging, discarding and the snapshots that undo it. */
export function createWorkingTree(ctx: WorkspaceContext) {
  const { backend, tabs, ws } = ctx;

  /**
   * Stores a new status. An open working diff is reloaded (`reloadDiff`: a file may have
   * changed without its status changing) or closed when its file left that list.
   */
  function applyStatus(tab: RepoTab, status: WorkingStatus, reloadDiff = false): void {
    const changed = JSON.stringify(tab.status) !== JSON.stringify(status);
    if (changed) tab.status = status;
    if (tab.compareWorktree && (changed || reloadDiff)) void ws.reloadWorktreeCompare(tab);
    const open = tab.workDiff;
    if (!open) return;
    const list = open.area === "staged" ? status.staged : status.unstaged;
    if (!list.some((entry) => entry.path === open.entry.path)) tab.workDiff = null;
    else if (changed || reloadDiff) tab.workDiffVersion++;
  }

  /** Reads the status again; changes arriving meanwhile are grouped into one more read. */
  async function refreshStatus(tab: RepoTab, reloadDiff = false): Promise<void> {
    if (tab.statusRefreshing) {
      tab.statusQueued = true;
      return;
    }
    tab.statusRefreshing = true;
    try {
      do {
        tab.statusQueued = false;
        try {
          applyStatus(tab, await backend.status(tab.id), reloadDiff);
          void offerSpeedUp(tab);
        } catch {
          // A repository without a working tree, or a transient failure: keep what we have.
        }
      } while (tab.statusQueued && tabs.value.includes(tab));
    } finally {
      tab.statusRefreshing = false;
    }
  }

  /** On a large working tree a slow status is worth fixing: offer, once, to switch on git's cache. */
  async function offerSpeedUp(tab: RepoTab): Promise<void> {
    if (tab.speedChecks >= 3) return;
    tab.speedChecks++;
    try {
      const hint = await backend.statusHint(tab.id);
      if (!hint.canSpeedUp) return;
      tab.speedChecks = 3;
      ws.notify(
        "info",
        `Reading the changes takes ${(hint.lastMs / 1000).toFixed(1)} s in this large repository. Git can remember its folder scan to make it much faster; that adds one setting (core.untrackedCache) to this repository.`,
        {
          label: "Turn it on",
          run: async () => {
            const faster = await ws.write(tab, () => backend.speedUpStatus(tab.id));
            if (faster) {
              ws.notify(
                "info",
                `Done: the status now takes ${(faster.lastMs / 1000).toFixed(1)} s.`,
              );
            }
          },
        },
      );
    } catch {
      // Not worth bothering the user with.
    }
  }

  /** Selects the working tree row: the panel shows the changes and the commit box. */
  function selectWip(tab: RepoTab): void {
    ws.clearSelection(tab);
    tab.wip = true;
    tab.workDiff = null;
    void refreshStatus(tab);
  }

  const openWorkDiff = (tab: RepoTab, entry: StatusEntry, area: Area): void => {
    tab.workDiff = { entry, area };
    tab.openFile = null;
  };

  const closeWorkDiff = (tab: RepoTab): void => {
    tab.workDiff = null;
  };

  /** Diff of the open working tree file. */
  function workingDiff(tab: RepoTab, force = false): Promise<FileDiff> {
    if (!tab.workDiff) return Promise.reject(new Error("no file selected"));
    return backend.workingDiff(tab.id, tab.workDiff.entry, tab.workDiff.area, force);
  }

  const stage = (tab: RepoTab, paths: string[]) =>
    ws.writeStatus(tab, () => backend.stage(tab.id, paths));

  /** Ignores files from now on: `pattern` is added to the `.gitignore` of the root. */
  const addToGitignore = (tab: RepoTab, pattern: string) =>
    ws.writeStatus(tab, () => backend.addToGitignore(tab.id, pattern));

  const unstage = (tab: RepoTab, paths: string[]) =>
    ws.writeStatus(tab, () => backend.unstage(tab.id, paths));

  const stageHunk = (tab: RepoTab, path: string, hunkId: string) =>
    ws.writeStatus(tab, () => backend.stageHunk(tab.id, path, hunkId));

  const unstageHunk = (tab: RepoTab, path: string, hunkId: string) =>
    ws.writeStatus(tab, () => backend.unstageHunk(tab.id, path, hunkId));

  const stageLines = (tab: RepoTab, path: string, hunkId: string, lines: number[]) =>
    ws.writeStatus(tab, () => backend.stageLines(tab.id, path, hunkId, lines));

  const unstageLines = (tab: RepoTab, path: string, hunkId: string, lines: number[]) =>
    ws.writeStatus(tab, () => backend.unstageLines(tab.id, path, hunkId, lines));

  /** Throws away the unstaged changes of files; Undo (in the notice) brings them back. */
  async function discard(tab: RepoTab, paths: string[]): Promise<void> {
    const result = await ws.write(tab, () => backend.discard(tab.id, paths));
    if (!result) return;
    applyStatus(tab, result.status);
    const snapshot = result.snapshot;
    if (!snapshot) return;
    const count = snapshot.paths.length;
    ws.notify("info", `Discarded ${count} file${count === 1 ? "" : "s"}.`, {
      label: "Undo",
      run: () => restoreSnapshot(tab, snapshot.reference),
    });
    void loadSnapshots(tab);
  }

  async function restoreSnapshot(tab: RepoTab, reference: string): Promise<void> {
    const result = await ws.write(tab, () => backend.restoreSnapshot(tab.id, reference));
    if (!result) return;
    applyStatus(tab, result.status, true);
    ws.notify("info", "Changes restored.");
    void loadSnapshots(tab);
  }

  async function loadSnapshots(tab: RepoTab): Promise<void> {
    try {
      tab.snapshots = await backend.snapshots(tab.id);
    } catch {
      tab.snapshots = [];
    }
  }

  return {
    applyStatus,
    refreshStatus,
    offerSpeedUp,
    selectWip,
    openWorkDiff,
    closeWorkDiff,
    workingDiff,
    stage,
    addToGitignore,
    unstage,
    stageHunk,
    unstageHunk,
    stageLines,
    unstageLines,
    discard,
    restoreSnapshot,
    loadSnapshots,
  };
}
