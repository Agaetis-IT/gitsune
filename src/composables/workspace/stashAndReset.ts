import { type CommitOpResult, type ResetMode, type StashEntry } from "@/lib/api";
import type { CommitTarget, RepoTab } from "./types";
import type { WorkspaceContext } from "./context";

/** Stash, cherry-pick, revert and reset. */
export function createStashAndReset(ctx: WorkspaceContext) {
  const { backend, ws } = ctx;

  /** The stashes are stations of the graph: it is drawn again when one is made, used or dropped. */
  function reloadStashes(tab: RepoTab): void {
    void loadStashes(tab);
    void ws.refreshGraph(tab);
  }

  async function loadStashes(tab: RepoTab): Promise<void> {
    try {
      tab.stashes = await backend.stashes(tab.id);
    } catch {
      tab.stashes = [];
    }
  }

  const askStash = (tab: RepoTab) => ws.openDialog(tab, { type: "stash" });

  const askDropStash = (tab: RepoTab, stash: StashEntry) =>
    ws.openDialog(tab, { type: "dropStash", stash });

  /** Reset `branch` (the checked-out one by default) to a commit. */
  const askReset = (
    tab: RepoTab,
    target: CommitTarget,
    branch: string | null = tab.headBranch,
    choose = true,
  ) => ws.openDialog(tab, { type: "reset", target, branch, choose });

  async function stashChanges(
    tab: RepoTab,
    message: string,
    includeUntracked: boolean,
    keepIndex: boolean,
  ): Promise<void> {
    const status = await ws.write(tab, () =>
      backend.stashPush(tab.id, message.trim() || null, includeUntracked, keepIndex),
    );
    if (!status) return;
    ws.applyStatus(tab, status, true);
    ws.closeDialog(tab);
    reloadStashes(tab);
    ws.notify("info", "Your changes are in the stash.");
  }

  /** Applies a stash; `pop` also removes it from the list once it was applied. */
  async function applyStash(tab: RepoTab, stash: StashEntry, pop: boolean): Promise<void> {
    const status = await ws.write(tab, () =>
      pop
        ? backend.stashPop(tab.id, stash.reference, stash.id, false)
        : backend.stashApply(tab.id, stash.reference, stash.id, false),
    );
    reloadStashes(tab);
    if (!status) {
      ws.reportInline(tab);
      void ws.refreshStatus(tab, true);
      return;
    }
    ws.applyStatus(tab, status, true);
    ws.notify("info", pop ? "Stash applied and removed from the list." : "Stash applied.");
  }

  async function dropStash(tab: RepoTab, stash: StashEntry): Promise<void> {
    const dropped = await ws.write(tab, () => backend.stashDrop(tab.id, stash.reference, stash.id));
    reloadStashes(tab);
    if (!dropped) return;
    ws.closeDialog(tab);
    ws.applyStatus(tab, dropped.status);
    ws.notify("info", "Stash dropped.", {
      label: "Undo",
      run: async () => {
        const status = await ws.write(tab, () =>
          backend.stashRestore(tab.id, dropped.id, dropped.message),
        );
        if (status) ws.applyStatus(tab, status);
        reloadStashes(tab);
        if (status) ws.notify("info", "The stash is back in the list.");
      },
    });
  }

  async function takeBackReplay(tab: RepoTab, before: string, after: string): Promise<void> {
    const status = await ws.write(tab, () => backend.undoReplay(tab.id, before, after));
    if (status) {
      ws.applyStatus(tab, status, true);
      ws.notify("info", "Undone.");
    }
  }

  /** A cherry-pick or a revert that stopped on conflicts is left in progress, like a merge. */
  function stoppedOnConflicts(
    tab: RepoTab,
    verb: string,
    commit: CommitTarget,
    result: CommitOpResult,
  ): boolean {
    if (!result.conflicts) return false;
    ws.applyStatus(tab, result.status, true);
    ws.notify(
      "error",
      `${verb} ${commit.label} stopped on conflicts: resolve them, then continue (or abort).`,
    );
    ws.openResolver(tab);
    return true;
  }

  /** Copies a commit onto the current branch (conflicts are left to resolve). */
  async function cherryPick(tab: RepoTab, commit: CommitTarget): Promise<void> {
    const result = await ws.write(tab, () => backend.cherryPick(tab.id, commit.id));
    if (!result) return ws.reportInline(tab);
    if (stoppedOnConflicts(tab, "Cherry-picking", commit, result)) return;
    ws.applyStatus(tab, result.status, true);
    ws.notify("info", `Cherry-picked ${commit.label}.`, {
      label: "Undo",
      run: () => takeBackReplay(tab, result.before, result.after),
    });
  }

  /** Adds a commit that undoes another one (conflicts are left to resolve). */
  async function revert(tab: RepoTab, commit: CommitTarget): Promise<void> {
    const result = await ws.write(tab, () => backend.revert(tab.id, commit.id));
    if (!result) return ws.reportInline(tab);
    if (stoppedOnConflicts(tab, "Reverting", commit, result)) return;
    ws.applyStatus(tab, result.status, true);
    ws.notify("info", `Reverted ${commit.label}.`, {
      label: "Undo",
      run: () => takeBackReplay(tab, result.before, result.after),
    });
  }

  /**
   * Moves a local branch to a commit. The checked-out branch is reset as HEAD; another branch only
   * has its ref moved, and a branch that does not exist yet is created at the commit.
   */
  async function resetBranch(
    tab: RepoTab,
    branch: string,
    target: CommitTarget,
    mode: ResetMode,
  ): Promise<void> {
    const result = await ws.write(tab, () => backend.resetBranch(tab.id, branch, target.id, mode));
    if (!result) return ws.reportInline(tab);
    ws.closeDialog(tab);
    ws.applyStatus(tab, result.status, true);
    const before = result.before;
    if (before === null) {
      ws.notify("info", `Created ${branch} at ${target.label}.`, {
        label: "Undo",
        run: async () => {
          const undone = await ws.write(tab, () =>
            backend.undoBranchReset(tab.id, branch, null, result.after),
          );
          if (undone) {
            ws.applyStatus(tab, undone, true);
            ws.notify("info", `Deleted ${branch} again.`);
          }
        },
      });
      return;
    }
    const snapshot = result.snapshot;
    const discarded = snapshot ? " Your uncommitted changes were discarded." : "";
    ws.notify("info", `Moved ${branch} to ${target.label} (${mode}).${discarded}`, {
      label: "Undo",
      run: async () => {
        const undone = result.current
          ? ((
              await ws.write(tab, () =>
                backend.undoReset(tab.id, before, result.after, snapshot?.reference ?? null),
              )
            )?.status ?? null)
          : await ws.write(tab, () =>
              backend.undoBranchReset(tab.id, branch, before, result.after),
            );
        if (undone) {
          ws.applyStatus(tab, undone, true);
          ws.notify("info", `${branch} is back where it was.`);
        }
      },
    });
  }

  async function reset(tab: RepoTab, target: CommitTarget, mode: ResetMode): Promise<void> {
    const result = await ws.write(tab, () => backend.reset(tab.id, target.id, mode));
    if (!result) return ws.reportInline(tab);
    ws.closeDialog(tab);
    ws.applyStatus(tab, result.status, true);
    const snapshot = result.snapshot;
    const discarded = snapshot ? " Your uncommitted changes were discarded." : "";
    ws.notify(
      "info",
      `Moved ${tab.headBranch ?? "HEAD"} to ${target.label} (${mode}).${discarded}`,
      {
        label: "Undo",
        run: async () => {
          const undone = await ws.write(tab, () =>
            backend.undoReset(tab.id, result.before, result.after, snapshot?.reference ?? null),
          );
          if (undone) {
            ws.applyStatus(tab, undone.status, true);
            ws.notify("info", "The branch is back where it was.");
          }
        },
      },
    );
  }

  return {
    reloadStashes,
    loadStashes,
    askStash,
    askDropStash,
    askReset,
    stashChanges,
    applyStash,
    dropStash,
    takeBackReplay,
    cherryPick,
    revert,
    resetBranch,
    reset,
  };
}
