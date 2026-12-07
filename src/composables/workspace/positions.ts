import { type ReflogEntry, toGitError } from "@/lib/api";
import { type RepoTab } from "./types";
import type { WorkspaceContext } from "./context";

/** Read-only mode, the history of positions (reflog) with its Undo, and the activity log. */
export function createPositions(ctx: WorkspaceContext) {
  const { backend, readOnlyStore, historyOpen, ws } = ctx;

  async function setReadOnly(tab: RepoTab, readOnly: boolean): Promise<void> {
    try {
      await backend.setReadOnly(tab.id, readOnly);
      tab.readOnly = readOnly;
      readOnlyStore.set(tab.id, readOnly);
    } catch (error) {
      ws.notify("error", toGitError(error).message);
    }
  }

  async function loadReflog(tab: RepoTab): Promise<void> {
    try {
      tab.reflog = await backend.reflog(tab.id);
    } catch {
      tab.reflog = [];
    }
  }

  /** Takes back the last operation that moved HEAD; the notice offers to take it back again. */
  async function undoLast(tab: RepoTab): Promise<void> {
    const result = await ws.write(tab, () => backend.undoLast(tab.id));
    if (!result) return ws.reportInline(tab);
    ws.applyStatus(tab, result.status, true);
    ws.notify("info", `Undid ${result.undone}.`, { label: "Redo", run: () => undoLast(tab) });
    if (historyOpen.value) void loadReflog(tab);
  }

  /** Puts the branch back where it was at a point of the history. */
  async function restoreHead(tab: RepoTab, entry: ReflogEntry): Promise<void> {
    const status = await ws.write(tab, () => backend.restoreHead(tab.id, entry.id));
    if (!status) return ws.reportInline(tab);
    ws.applyStatus(tab, status, true);
    ws.notify("info", `Moved ${tab.headBranch ?? "HEAD"} back to ${entry.id.slice(0, 7)}.`);
    void loadReflog(tab);
  }

  async function loadActivity(tab: RepoTab): Promise<void> {
    try {
      tab.activity = await backend.activity(tab.id);
    } catch {
      tab.activity = [];
    }
  }

  async function clearActivity(tab: RepoTab): Promise<void> {
    await backend.clearActivity(tab.id).catch(() => {});
    tab.activity = [];
  }

  return {
    setReadOnly,
    loadReflog,
    undoLast,
    restoreHead,
    loadActivity,
    clearActivity,
  };
}
