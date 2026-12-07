import { type MergeMode, type Side, type WorkingStatus } from "@/lib/api";
import type { RepoTab } from "./types";
import { INLINE_ERRORS } from "./writes";
import type { WorkspaceContext } from "./context";

/** Merge, the conflict resolver, and continuing, skipping or aborting an operation. */
export function createMerge(ctx: WorkspaceContext) {
  const { backend, ws } = ctx;

  const OPERATION_NAMES = {
    merge: "merge",
    rebase: "rebase",
    cherryPick: "cherry-pick",
    revert: "revert",
  } as const;

  function openResolver(tab: RepoTab, path?: string): void {
    const first = tab.status?.conflicted[0]?.path ?? "";
    tab.resolverPath = path ?? first;
  }

  const closeResolver = (tab: RepoTab): void => {
    tab.resolverPath = null;
  };

  /** After a file was settled: go to the next one, or close the resolver when none is left. */
  function afterResolved(tab: RepoTab, status: WorkingStatus): void {
    ws.applyStatus(tab, status, true);
    if (status.conflicted.length > 0) {
      tab.resolverPath = status.conflicted[0].path;
    } else {
      closeResolver(tab);
      ws.notify(
        "info",
        status.operation
          ? `Every conflict is resolved. Continue the ${OPERATION_NAMES[status.operation.kind]} when you are ready.`
          : "Every conflict is resolved.",
      );
    }
  }

  async function askMerge(tab: RepoTab, target: string): Promise<void> {
    const info = await backend.mergeInfo(tab.id, target).catch(() => null);
    ws.openDialog(tab, { type: "merge", target, info });
  }

  async function merge(
    tab: RepoTab,
    target: string,
    mode: MergeMode,
    message: string,
  ): Promise<void> {
    const result = await ws.write(tab, () =>
      backend.merge(tab.id, target, mode, message.trim() || null),
    );
    if (!result) {
      const failure = tab.writeError;
      if (failure && INLINE_ERRORS.includes(failure.kind)) ws.notify("error", failure.message);
      return;
    }
    ws.closeDialog(tab);
    ws.applyStatus(tab, result.status, true);
    const undo = {
      label: "Undo",
      run: async () => {
        const status = await ws.write(tab, () =>
          backend.undoReplay(tab.id, result.before, result.after),
        );
        if (status) {
          ws.applyStatus(tab, status, true);
          ws.notify("info", "Merge undone.");
        }
      },
    };
    switch (result.outcome) {
      case "upToDate":
        ws.notify("info", `${target} is already part of this branch: nothing to merge.`);
        break;
      case "fastForward":
        ws.notify("info", `Fast-forwarded to ${target}.`, undo);
        break;
      case "merged":
        tab.lastMerge = result.after;
        ws.notify("info", `Merged ${target}.`, undo);
        break;
      case "squashed":
        ws.notify("info", `The changes of ${target} are staged. Commit them when you are ready.`);
        break;
      case "conflicts":
        ws.notify(
          "error",
          `Merging ${target} stopped on conflicts: resolve them, then continue (or abort the merge).`,
        );
        openResolver(tab);
        break;
    }
  }

  async function resolveFile(tab: RepoTab, path: string, content: string): Promise<boolean> {
    const status = await ws.write(tab, () => backend.resolveFile(tab.id, path, content));
    if (!status) return false;
    afterResolved(tab, status);
    return true;
  }

  async function resolveSide(tab: RepoTab, path: string, side: Side): Promise<boolean> {
    const status = await ws.write(tab, () => backend.resolveSide(tab.id, path, side));
    if (!status) return false;
    afterResolved(tab, status);
    return true;
  }

  async function continueOperation(tab: RepoTab): Promise<void> {
    const wasRebase = tab.status?.operation?.kind === "rebase";
    const name = tab.status?.operation ? OPERATION_NAMES[tab.status.operation.kind] : "operation";
    const status = await ws.write(tab, () => backend.continueOperation(tab.id));
    if (!status) {
      const failure = tab.writeError;
      if (failure && INLINE_ERRORS.includes(failure.kind)) ws.notify("error", failure.message);
      return;
    }
    ws.applyStatus(tab, status, true);
    if (status.conflicted.length > 0) {
      openResolver(tab);
      ws.notify("error", `Continued the ${name}: the next commit conflicts.`);
      return;
    }
    closeResolver(tab);
    if (status.operation) {
      ws.notify("info", `Continued the ${name}: it stopped again.`);
      return;
    }
    const before = wasRebase ? tab.rebaseBefore : null;
    const after = status.head;
    tab.rebaseBefore = null;
    ws.notify(
      "info",
      `The ${name} is finished.`,
      before && after
        ? {
            label: "Undo",
            run: async () => {
              const undone = await ws.write(tab, () => backend.undoReplay(tab.id, before, after));
              if (undone) {
                ws.applyStatus(tab, undone, true);
                ws.notify("info", "Rebase undone.");
              }
            },
          }
        : undefined,
    );
  }

  const askAbortOperation = (tab: RepoTab) => ws.openDialog(tab, { type: "abortOperation" });

  async function abortOperation(tab: RepoTab): Promise<void> {
    const status = await ws.write(tab, () => backend.abortOperation(tab.id));
    if (!status) return;
    ws.closeDialog(tab);
    closeResolver(tab);
    tab.rebaseBefore = null;
    ws.applyStatus(tab, status, true);
    ws.notify("info", "Cancelled: the repository is back where it was.");
  }

  async function skipOperation(tab: RepoTab): Promise<void> {
    const status = await ws.write(tab, () => backend.skipOperation(tab.id));
    if (!status) {
      const failure = tab.writeError;
      if (failure && INLINE_ERRORS.includes(failure.kind)) ws.notify("error", failure.message);
      return;
    }
    ws.applyStatus(tab, status, true);
    if (status.conflicted.length > 0) {
      openResolver(tab);
      ws.notify("info", "Skipped that commit. The next one conflicts too.");
    } else {
      closeResolver(tab);
      ws.notify(
        "info",
        status.operation ? "Skipped that commit." : "Skipped. The operation is finished.",
      );
    }
  }

  async function conflictFile(tab: RepoTab, path: string) {
    return backend.conflictFile(tab.id, path);
  }

  return {
    openResolver,
    closeResolver,
    afterResolved,
    askMerge,
    merge,
    resolveFile,
    resolveSide,
    continueOperation,
    askAbortOperation,
    abortOperation,
    skipOperation,
    conflictFile,
  };
}
