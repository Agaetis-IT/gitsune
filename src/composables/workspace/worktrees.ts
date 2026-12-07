import { type Worktree } from "@/lib/api";
import { folderName, freeBranches, samePath } from "@/lib/worktrees";
import { type RepoTab, message } from "./types";
import type { WorkspaceContext } from "./context";

/** The working trees of a repository. */
export function createWorktrees(ctx: WorkspaceContext) {
  const { backend, tabs, ws } = ctx;

  /** The last read of the working trees asked for each tab: an older answer is dropped. */
  const requests = new WeakMap<RepoTab, number>();

  async function loadWorktrees(tab: RepoTab): Promise<void> {
    const request = (requests.get(tab) ?? 0) + 1;
    requests.set(tab, request);
    let trees: Worktree[];
    try {
      trees = await backend.worktrees(tab.id);
    } catch {
      trees = [];
    }
    // A read that started before a change (an automatic refresh, say) must not bring back the
    // list as it was, nor fill a tab that was closed meanwhile.
    if (requests.get(tab) === request && tabs.value.includes(tab)) tab.worktrees = trees;
  }

  /**
   * Reads the working trees again in every open tab of the repository of `tab` (its main working
   * tree and the linked ones), as they all list the same ones. `known` are working trees the tab
   * listed before the change, so tabs of a working tree just removed are found too.
   */
  async function reloadAllWorktrees(
    tab: RepoTab,
    known: Worktree[] = tab.worktrees,
  ): Promise<void> {
    const paths = [tab.path, ...known.map((tree) => tree.path)];
    const related = tabs.value.filter((other) => paths.some((path) => samePath(other.path, path)));
    await Promise.all(related.map((other) => loadWorktrees(other)));
  }

  /** Opens a working tree in its own tab (or shows the one that is open). */
  const openWorktree = (tree: Worktree): Promise<void> => ws.openPath(tree.path);

  /**
   * Opens a working tree in the editor or the terminal. These act on a repository, so the working
   * tree is opened in its own tab first (which then shows).
   */
  async function openWorktreeIn(
    tree: Worktree,
    kind: "editor" | "terminal",
    app: string,
  ): Promise<void> {
    await ws.openPath(tree.path);
    const opened = tabs.value.find((tab) => samePath(tab.path, tree.path));
    if (!opened) return;
    if (kind === "editor") await ws.openInEditor(opened, app, null);
    else await ws.openInTerminal(opened, app);
  }

  /** Asks where to put a new working tree, for `branch` when given. */
  function askCreateWorktree(tab: RepoTab, branch: string | null = null): void {
    tab.writeError = null;
    tab.dialog = {
      type: "createWorktree",
      branches: freeBranches(tab.refs, tab.worktrees),
      branch,
      error: null,
    };
  }

  /**
   * Creates the working tree and, when asked, opens it. A refusal of git stays in the dialog.
   * `branch` is existing unless `newBranch`, which creates it from `start` (HEAD when empty).
   */
  async function createWorktree(
    tab: RepoTab,
    form: { path: string; branch: string; newBranch: boolean; start: string; open: boolean },
  ): Promise<void> {
    const dialog = tab.dialog;
    if (dialog?.type !== "createWorktree" || tab.busy) return;
    tab.busy = true;
    try {
      await backend.addWorktree(
        tab.id,
        form.path.trim(),
        form.branch.trim(),
        form.newBranch,
        form.newBranch && form.start.trim() ? form.start.trim() : null,
      );
    } catch (error) {
      if (tab.dialog === dialog) tab.dialog = { ...dialog, error: message(error) };
      return;
    } finally {
      tab.busy = false;
    }
    ws.closeDialog(tab);
    ws.notify("info", `Created the working tree ${folderName(form.path)}.`);
    await reloadAllWorktrees(tab);
    if (form.open) await ws.openPath(form.path.trim());
  }

  function askRemoveWorktree(tab: RepoTab, tree: Worktree): void {
    if (tree.isMain) return;
    tab.writeError = null;
    tab.dialog = { type: "removeWorktree", worktree: tree, error: null };
  }

  /** Removes the folder with `git worktree remove`; changes there make git refuse unless `force`. */
  async function removeWorktree(tab: RepoTab, tree: Worktree, force: boolean): Promise<void> {
    const dialog = tab.dialog;
    if (tab.busy) return;
    tab.busy = true;
    try {
      await backend.removeWorktree(tab.id, tree.path, force);
    } catch (error) {
      if (dialog?.type === "removeWorktree" && tab.dialog === dialog) {
        tab.dialog = { ...dialog, error: message(error) };
      } else {
        ws.notify("error", message(error));
      }
      return;
    } finally {
      tab.busy = false;
    }
    ws.closeDialog(tab);
    const known = tab.worktrees;
    // A tab open on the removed folder has nothing left to show.
    const open = tabs.value.find((other) => samePath(other.path, tree.path));
    if (open) await ws.closeTab(open.id);
    ws.notify("info", `Removed the working tree ${folderName(tree.path)}.`);
    await reloadAllWorktrees(tab, known);
  }

  async function toggleLockWorktree(tab: RepoTab, tree: Worktree): Promise<void> {
    try {
      await backend.lockWorktree(tab.id, tree.path, tree.locked === null);
    } catch (error) {
      ws.notify("error", message(error));
    }
    await reloadAllWorktrees(tab);
  }

  async function pruneWorktrees(tab: RepoTab): Promise<void> {
    try {
      await backend.pruneWorktrees(tab.id);
      ws.notify("info", "Forgot the working trees whose folder is gone.");
    } catch (error) {
      ws.notify("error", message(error));
    }
    await reloadAllWorktrees(tab);
  }

  return {
    loadWorktrees,
    openWorktree,
    openWorktreeIn,
    askCreateWorktree,
    createWorktree,
    askRemoveWorktree,
    removeWorktree,
    toggleLockWorktree,
    pruneWorktrees,
  };
}
