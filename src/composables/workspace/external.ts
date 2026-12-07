import { type DifftoolTarget } from "@/lib/api";
import { type RepoTab, message } from "./types";
import type { WorkspaceContext } from "./context";

/** Opening things outside the application: editor, terminal, diff tool. */
export function createExternal(ctx: WorkspaceContext) {
  const { backend, ws } = ctx;

  /** Opens the repository, or one file of it, in the editor. */
  async function openInEditor(tab: RepoTab, editor: string, path: string | null): Promise<void> {
    try {
      await backend.openInEditor(tab.id, editor, path);
    } catch (error) {
      ws.notify("error", message(error));
    }
  }

  /**
   * Shows the open diff in the diff tool of the git configuration: the working tree file, the
   * file of the commit, or of the comparison. Runs in `terminal` when one is given.
   */
  async function openDifftool(tab: RepoTab, terminal: string | null): Promise<void> {
    const work = tab.workDiff;
    const target: DifftoolTarget = work
      ? {
          id: null,
          base: null,
          worktree: false,
          staged: work.area === "staged",
          path: work.entry.path,
          oldPath: work.entry.oldPath,
        }
      : {
          id: tab.selectedCommit?.id ?? null,
          base: tab.compareBase?.id ?? null,
          worktree: tab.compareWorktree,
          staged: false,
          path: tab.openFile?.path ?? null,
          oldPath: tab.openFile?.oldPath ?? null,
        };
    if (!work && !target.id) return;
    try {
      await backend.openDifftool(tab.id, target, terminal);
    } catch (error) {
      ws.notify("error", message(error));
    }
  }

  /** Opens a terminal in the repository. */
  async function openInTerminal(tab: RepoTab, terminal: string): Promise<void> {
    try {
      await backend.openInTerminal(tab.id, terminal);
    } catch (error) {
      ws.notify("error", message(error));
    }
  }

  return {
    openInEditor,
    openDifftool,
    openInTerminal,
  };
}
