import {
  type CheckoutTarget,
  type DeletedBranch,
  type DeletedTag,
  type DirtyStrategy,
} from "@/lib/api";
import { folderName, worktreeOfRefusal } from "@/lib/worktrees";
import type { CommitTarget, RepoTab } from "./types";
import type { WorkspaceContext } from "./context";

/** Branches, checkout and tags. */
export function createBranches(ctx: WorkspaceContext) {
  const { backend, ws } = ctx;

  const askCreateBranch = (tab: RepoTab, start: CommitTarget | null) =>
    ws.openDialog(tab, { type: "createBranch", start });

  const askRenameBranch = (tab: RepoTab, name: string) =>
    ws.openDialog(tab, { type: "renameBranch", name });

  /**
   * The remote-tracking branch with the same name as the local branch `name` (`origin/topic` for
   * `topic`, never `origin/feature/topic`); `origin` first when several remotes have it.
   */
  function remoteCopyOf(tab: RepoTab, name: string): string | null {
    const copies = tab.refs.filter(
      (ref) => ref.kind === "remote" && ref.name.slice(ref.name.indexOf("/") + 1) === name,
    );
    return (copies.find((ref) => ref.name.startsWith("origin/")) ?? copies[0])?.name ?? null;
  }

  const askDeleteBranch = (tab: RepoTab, name: string) =>
    ws.openDialog(tab, {
      type: "deleteBranch",
      name,
      unmerged: null,
      tracking: remoteCopyOf(tab, name),
    });

  const askCreateTag = (tab: RepoTab, target: CommitTarget | null) =>
    ws.openDialog(tab, { type: "createTag", target });

  const askDeleteTag = (tab: RepoTab, name: string) =>
    ws.openDialog(tab, { type: "deleteTag", name });

  const askUpstream = (tab: RepoTab, branch: string) =>
    ws.openDialog(tab, { type: "upstream", branch });

  const targetLabel = (target: CheckoutTarget): string =>
    target.kind === "commit" ? target.id.slice(0, 7) : target.name;

  /**
   * Switches branch (or detaches HEAD). When local changes are in the way a dialog offers to
   * stash or discard them; `strategy` is the answer to that dialog.
   */
  async function checkout(
    tab: RepoTab,
    target: CheckoutTarget,
    strategy: DirtyStrategy | null = null,
  ): Promise<void> {
    const result = await ws.write(tab, () => backend.checkout(tab.id, target, strategy));
    if (!result) {
      const failure = tab.writeError;
      if (failure?.kind === "wouldOverwriteChanges") {
        tab.dialog = {
          type: "dirtyCheckout",
          target,
          files: failure.files,
          message: failure.message,
        };
      }
      const elsewhere = failure ? worktreeOfRefusal(failure.message) : null;
      if (elsewhere) {
        // The branch is open in another working tree: say so, and offer to go there.
        tab.writeError = null;
        ws.notify(
          "error",
          `${targetLabel(target)} is checked out in another working tree (${folderName(elsewhere)}), so it cannot be checked out here.`,
          { label: "Open it", run: () => ws.openPath(elsewhere) },
        );
      }
      return;
    }
    ws.closeDialog(tab);
    ws.applyStatus(tab, result.status, true);
    const label = targetLabel(target);
    const where = result.status.detached ? `Detached HEAD at ${label}` : `Switched to ${label}`;
    const snapshot = result.snapshot;
    if (result.stashConflict) {
      ws.notify(
        "error",
        `${where}, but applying your stashed changes conflicted. They are still in the stash (git stash list).`,
      );
    } else if (snapshot) {
      ws.notify("info", `${where}. Your changes were discarded.`, {
        label: "Undo",
        run: () => ws.restoreSnapshot(tab, snapshot.reference),
      });
    } else if (result.stashed) {
      ws.notify("info", `${where}. Your changes were stashed and applied again.`);
    } else {
      ws.notify("info", `${where}.`);
    }
  }

  async function createBranch(
    tab: RepoTab,
    name: string,
    start: string | null,
    checkout: boolean,
  ): Promise<boolean> {
    const status = await ws.write(tab, () => backend.createBranch(tab.id, name, start, checkout));
    if (!status) return false;
    ws.closeDialog(tab);
    ws.applyStatus(tab, status, true);
    ws.notify("info", checkout ? `Created and switched to ${name}.` : `Created branch ${name}.`);
    return true;
  }

  async function renameBranch(tab: RepoTab, oldName: string, newName: string): Promise<boolean> {
    const status = await ws.write(tab, () => backend.renameBranch(tab.id, oldName, newName));
    if (!status) return false;
    ws.closeDialog(tab);
    ws.applyStatus(tab, status);
    ws.notify("info", `Renamed ${oldName} to ${newName}.`);
    return true;
  }

  /**
   * Deletes a branch. A branch with commits that are not merged anywhere else is first
   * refused (the dialog then shows git's warning); `force` is the answer to that warning.
   * `onRemote` (`origin/topic`) also deletes the branch on the server, once the local one is
   * gone: a refusal of the first leaves the second alone.
   */
  async function deleteBranch(
    tab: RepoTab,
    name: string,
    force = false,
    onRemote: string | null = null,
  ): Promise<void> {
    const deleted = await ws.write(tab, () => backend.deleteBranch(tab.id, name, force, false));
    if (!deleted) {
      const failure = tab.writeError;
      if (failure?.kind === "notFullyMerged") {
        const tracking = tab.dialog?.type === "deleteBranch" ? tab.dialog.tracking : null;
        tab.dialog = { type: "deleteBranch", name, unmerged: failure.message, tracking };
      }
      return;
    }
    ws.closeDialog(tab);
    ws.applyStatus(tab, deleted.status);
    ws.notify("info", `Deleted branch ${name}.`, {
      label: "Undo",
      run: () => restoreDeletedBranch(tab, deleted),
    });
    if (onRemote) {
      const slash = onRemote.indexOf("/");
      await ws.deleteRemoteBranch(tab, onRemote.slice(0, slash), onRemote.slice(slash + 1));
    }
  }

  async function restoreDeletedBranch(tab: RepoTab, deleted: DeletedBranch): Promise<void> {
    await ws.writeStatus(tab, () =>
      backend.restoreBranch(tab.id, deleted.name, deleted.tip, deleted.upstream),
    );
    if (!tab.writeError) ws.notify("info", `Branch ${deleted.name} is back.`);
  }

  async function setUpstream(
    tab: RepoTab,
    branch: string,
    upstream: string | null,
  ): Promise<boolean> {
    const status = await ws.write(tab, () => backend.setUpstream(tab.id, branch, upstream));
    if (!status) return false;
    ws.closeDialog(tab);
    ws.applyStatus(tab, status);
    ws.notify(
      "info",
      upstream ? `${branch} now tracks ${upstream}.` : `${branch} no longer tracks a branch.`,
    );
    return true;
  }

  async function createTag(
    tab: RepoTab,
    name: string,
    target: string | null,
    message: string | null,
  ): Promise<boolean> {
    const status = await ws.write(tab, () => backend.createTag(tab.id, name, target, message));
    if (!status) return false;
    ws.closeDialog(tab);
    ws.applyStatus(tab, status);
    ws.notify("info", `Created tag ${name}.`);
    return true;
  }

  async function deleteTag(tab: RepoTab, name: string): Promise<void> {
    const deleted = await ws.write(tab, () => backend.deleteTag(tab.id, name));
    if (!deleted) return;
    ws.closeDialog(tab);
    ws.applyStatus(tab, deleted.status);
    ws.notify("info", `Deleted tag ${name}.`, {
      label: "Undo",
      run: () => restoreDeletedTag(tab, deleted),
    });
  }

  async function restoreDeletedTag(tab: RepoTab, deleted: DeletedTag): Promise<void> {
    await ws.writeStatus(tab, () => backend.restoreTag(tab.id, deleted.name, deleted.target));
    if (!tab.writeError) ws.notify("info", `Tag ${deleted.name} is back.`);
  }

  return {
    askCreateBranch,
    askRenameBranch,
    remoteCopyOf,
    askDeleteBranch,
    askCreateTag,
    askDeleteTag,
    askUpstream,
    targetLabel,
    checkout,
    createBranch,
    renameBranch,
    deleteBranch,
    restoreDeletedBranch,
    setUpstream,
    createTag,
    deleteTag,
    restoreDeletedTag,
  };
}
