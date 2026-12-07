import { type TodoItem } from "@/lib/api";
import { type RepoTab } from "./types";
import { INLINE_ERRORS } from "./writes";
import type { WorkspaceContext } from "./context";

/** Rebase, plain or interactive, and folding staged changes into an older commit. */
export function createRebase(ctx: WorkspaceContext) {
  const { backend, ws } = ctx;

  /** Asks how to rebase the current branch onto `onto`, once the commits it would replay are known. */
  async function askRebase(tab: RepoTab, onto: string, interactive = false): Promise<void> {
    const plan = await backend.rebasePlan(tab.id, onto).catch(() => null);
    ws.openDialog(tab, { type: "rebase", onto, plan, interactive });
  }

  async function rebase(
    tab: RepoTab,
    onto: string,
    items: TodoItem[] | null,
    autostash: boolean,
  ): Promise<void> {
    const result = await ws.write(tab, () => backend.rebase(tab.id, onto, items, autostash));
    if (!result) {
      // The rebase may have stopped on something other than a conflict: the banner must show it.
      void ws.refreshStatus(tab, true);
      const failure = tab.writeError;
      if (failure?.kind === "wouldOverwriteChanges") {
        ws.notify(
          "error",
          "You have uncommitted changes. Commit or stash them first, or tick “Stash my changes while rebasing”.",
        );
      } else if (failure && INLINE_ERRORS.includes(failure.kind)) {
        ws.notify("error", failure.message);
      }
      return;
    }
    ws.closeDialog(tab);
    ws.applyStatus(tab, result.status, true);
    switch (result.outcome) {
      case "upToDate":
        ws.notify("info", `This branch is already on top of ${onto}.`);
        break;
      case "done":
        ws.notify("info", `Rebased onto ${onto}.`, {
          label: "Undo",
          run: async () => {
            const status = await ws.write(tab, () =>
              backend.undoReplay(tab.id, result.before, result.after),
            );
            if (status) {
              ws.applyStatus(tab, status, true);
              ws.notify("info", "Rebase undone.");
            }
          },
        });
        break;
      case "stopped":
        tab.rebaseBefore = result.before;
        ws.notify(
          "info",
          "The rebase stopped for you to edit a commit. Make your changes, commit or amend, then continue.",
        );
        break;
      case "conflicts":
        tab.rebaseBefore = result.before;
        ws.notify(
          "error",
          `The rebase stopped on conflicts: resolve them, then continue (or skip the commit, or abort).`,
        );
        ws.openResolver(tab);
        break;
    }
  }

  /** Folds the staged changes into an older commit of the branch, with an Undo. */
  async function fixupInto(
    tab: RepoTab,
    target: { id: string; label: string },
    allowPushed = false,
  ): Promise<void> {
    const result = await ws.write(tab, () => backend.fixupInto(tab.id, target.id, allowPushed));
    if (!result) {
      void ws.refreshStatus(tab, true);
      const failure = tab.writeError;
      if (failure?.kind === "rewritesPushed") {
        ws.notify("error", failure.message, {
          label: "Fold anyway",
          run: () => fixupInto(tab, target, true),
        });
        return;
      }
      if (failure && INLINE_ERRORS.includes(failure.kind)) ws.notify("error", failure.message);
      return;
    }
    ws.applyStatus(tab, result.status, true);
    if (result.outcome === "conflicts" || result.outcome === "stopped") {
      tab.rebaseBefore = result.before;
      ws.notify(
        "error",
        "Folding the changes stopped on conflicts: resolve them, then continue (or abort).",
      );
      if (result.outcome === "conflicts") ws.openResolver(tab);
      return;
    }
    ws.notify("info", `Folded the staged changes into ${target.label}.`, {
      label: "Undo",
      run: async () => {
        // Back to just after the fixup commit, then that commit taken back: the changes are
        // staged again, as before.
        const replayed = await ws.write(tab, () =>
          backend.undoReplay(tab.id, result.before, result.after),
        );
        if (!replayed) return;
        const status = await ws.write(tab, () =>
          backend.undoCommit(tab.id, result.original, result.before),
        );
        if (status) {
          ws.applyStatus(tab, status, true);
          ws.notify("info", "Fixup undone: the changes are staged again.");
        }
      },
    });
  }

  return {
    askRebase,
    rebase,
    fixupInto,
  };
}
