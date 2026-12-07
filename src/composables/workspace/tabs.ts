import { shallowReactive } from "vue";
import { toGitError } from "@/lib/api";
import { moveId } from "@/lib/tabOrder";
import {
  type BlankTab,
  type RepoTab,
  emptySearch,
  emptyDraft,
  message,
  describeOpenError,
} from "./types";
import type { WorkspaceContext } from "./context";

/** The tabs: opening, cloning, closing and ordering repositories; watching them for changes. */
export function createTabs(ctx: WorkspaceContext) {
  const {
    backend,
    recents,
    readOnlyStore,
    tabs,
    blanks,
    order,
    activeId,
    recentRepos,
    openError,
    opening,
    activeBlank,
    activityOpen,
    nextOpId,
    ws,
  } = ctx;

  /** Refreshes tabs when their repository changes on disk. Returns a function to stop. */
  async function watchRepos(): Promise<() => void> {
    const tabOf = (repoId: string) => tabs.value.find((candidate) => candidate.id === repoId);
    const stops = await Promise.all([
      backend.onRepoChanged((repoId) => {
        const tab = tabOf(repoId);
        if (tab) void ws.refreshGraph(tab);
      }),
      backend.onWorktreeChanged((repoId) => {
        const tab = tabOf(repoId);
        if (tab) void ws.refreshStatus(tab, true);
      }),
      backend.onActivityChanged((repoId) => {
        const tab = tabOf(repoId);
        if (tab && activityOpen.value && tab.id === activeId.value) void ws.loadActivity(tab);
      }),
      backend.onRemoteProgress((event) => {
        const blank = blanks.value.find((candidate) => candidate.id === event.repoId);
        if (blank?.clone?.id === event.opId) {
          const percent = /(\d{1,3})%/.exec(event.line);
          blank.clone = {
            ...blank.clone,
            line: event.line,
            percent: percent ? Math.min(100, Number(percent[1])) : blank.clone.percent,
          };
          return;
        }
        const tab = tabOf(event.repoId);
        if (tab?.remote?.id !== event.opId) return;
        const percent = /(\d{1,3})%/.exec(event.line);
        tab.remote = {
          ...tab.remote,
          line: event.line,
          percent: percent ? Math.min(100, Number(percent[1])) : tab.remote.percent,
        };
      }),
      backend.onAskpass((event) => {
        const blank = blanks.value.find((candidate) => candidate.id === event.repoId);
        if (blank?.clone?.id === event.opId) {
          blank.clone = {
            ...blank.clone,
            prompt: { promptId: event.promptId, text: event.prompt },
          };
          return;
        }
        const tab = tabOf(event.repoId);
        if (tab?.remote?.id !== event.opId) return;
        tab.remote = { ...tab.remote, prompt: { promptId: event.promptId, text: event.prompt } };
      }),
    ]);
    return () => stops.forEach((stop) => stop());
  }

  /** Removes a blank tab (the one that became a repository, or was closed). */
  function removeBlank(blank: BlankTab): void {
    blanks.value = blanks.value.filter((candidate) => candidate !== blank);
    order.value = order.value.filter((id) => id !== blank.id);
  }

  /** Puts the repository tabs in the order of the tab bar. */
  function syncRepoOrder(): void {
    const rank = new Map(order.value.map((id, index) => [id, index]));
    tabs.value = [...tabs.value].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  }

  /** Shows a new repository tab: in the place of the blank tab it was opened from, else last. */
  function placeTab(tab: RepoTab, from: BlankTab | null): void {
    if (from && blanks.value.includes(from)) {
      order.value = order.value.map((id) => (id === from.id ? tab.id : id));
      blanks.value = blanks.value.filter((candidate) => candidate !== from);
    } else {
      order.value = [...order.value, tab.id];
    }
    tabs.value = [...tabs.value, tab];
    syncRepoOrder();
  }

  /**
   * Opens a repository in a tab. A blank tab it is opened from (the one that is shown by
   * default) turns into the tab of the repository.
   */
  async function openPath(
    path: string,
    hidden: readonly string[] = [],
    from: BlankTab | null = activeBlank.value,
  ): Promise<void> {
    const trimmed = path.trim();
    if (!trimmed) return;
    opening.value = true;
    openError.value = "";
    try {
      const { info, refs } = await backend.open(trimmed);
      const existing = tabs.value.find((tab) => tab.id === info.id);
      if (existing) {
        if (from) removeBlank(from);
        activeId.value = existing.id;
        return;
      }
      const tab = shallowReactive<RepoTab>({
        id: info.id,
        name: info.isLinked && info.headBranch ? `${info.name} (${info.headBranch})` : info.name,
        path: info.path,
        headBranch: info.headBranch,
        refs,
        hidden: new Set(hidden),
        source: null,
        loading: false,
        error: "",
        selected: null,
        selectedCommit: null,
        compareBase: null,
        compareWorktree: false,
        compareVersion: 0,
        fileHistory: null,
        pendingFile: null,
        scrollTop: 0,
        request: 0,
        detail: null,
        detailLoading: false,
        detailError: "",
        detailRequest: 0,
        openFile: null,
        highlightLane: null,
        search: emptySearch(0),
        searchMode: "messages",
        topAnchor: null,
        anchor: null,
        refreshing: false,
        refreshQueued: false,
        status: null,
        statusRefreshing: false,
        statusQueued: false,
        wip: false,
        draft: emptyDraft(),
        workDiff: null,
        workDiffVersion: 0,
        readOnly: readOnlyStore.has(info.id),
        busy: false,
        writeError: null,
        identityRequired: false,
        snapshots: [],
        reflog: [],
        hosted: null,
        pullRequests: [],
        prStale: false,
        prLoading: false,
        prSignedOut: false,
        authors: [],
        worktrees: [],
        autoFetchedAt: 0,
        autoFetching: false,
        autoFetchError: null,
        focusAuthor: null,
        prLoadedAt: 0,
        activity: [],
        dialog: null,
        remote: null,
        stashes: [],
        resolverPath: null,
        rebaseBefore: null,
        lastMerge: null,
        speedChecks: 0,
      });
      placeTab(tab, from);
      activeId.value = tab.id;
      recentRepos.value = recents.add({ path: info.path, name: info.name, openedAt: Date.now() });
      if (tab.readOnly) void backend.setReadOnly(tab.id, true).catch(() => {});
      void ws.refreshStatus(tab);
      void ws.loadStashes(tab);
      void ws.loadWorktrees(tab);
      await ws.loadGraph(tab);
    } catch (error) {
      openError.value = describeOpenError(trimmed, error);
    } finally {
      opening.value = false;
    }
  }

  async function pickAndOpen(): Promise<void> {
    try {
      const path = await backend.pickFolder();
      if (path) await openPath(path);
    } catch (error) {
      openError.value = message(error);
    }
  }

  async function closeTab(id: string): Promise<void> {
    const index = order.value.indexOf(id);
    if (index === -1) return;
    const remaining = order.value.filter((other) => other !== id);
    order.value = remaining;
    const blank = blanks.value.find((candidate) => candidate.id === id);
    if (blank) {
      blanks.value = blanks.value.filter((candidate) => candidate !== blank);
      // A clone that is still running is stopped with its tab.
      if (blank.clone) void backend.cancelOperation(blank.clone.id).catch(() => {});
    } else {
      tabs.value = tabs.value.filter((tab) => tab.id !== id);
    }
    if (activeId.value === id) {
      activeId.value = remaining[index] ?? remaining[index - 1] ?? null;
    }
    if (blank) return;
    try {
      await backend.close(id);
    } catch {
      // The tab is gone either way.
    }
  }

  function activate(id: string): void {
    if (order.value.includes(id)) activeId.value = id;
  }

  let blankCount = 0;

  /** Adds a blank tab, to open, clone or pick a recent repository in. */
  function newTab(): BlankTab {
    const blank = shallowReactive<BlankTab>({
      blank: true,
      id: `blank-${++blankCount}`,
      name: "New tab",
      clone: null,
      cloneError: "",
    });
    blanks.value = [...blanks.value, blank];
    order.value = [...order.value, blank.id];
    activeId.value = blank.id;
    return blank;
  }

  /** Moves a tab so that it ends up at index `to` of the tab bar. */
  function reorderTab(id: string, to: number): void {
    const next = moveId(order.value, order.value.indexOf(id), to);
    if (next.every((other, index) => other === order.value[index])) return;
    order.value = next;
    syncRepoOrder();
  }

  /** Moves a tab one place to the left (-1) or to the right (1). */
  const shiftTabBy = (id: string, delta: -1 | 1): void =>
    reorderTab(id, order.value.indexOf(id) + delta);

  /**
   * Clones a repository into `name` inside `parent`, from the blank tab that is shown (one is
   * added when there is none), and opens it in that tab. A failure stays on the tab.
   */
  async function cloneRepository(url: string, parent: string, name: string): Promise<void> {
    const blank = activeBlank.value ?? newTab();
    if (blank.clone) return;
    const id = nextOpId();
    blank.cloneError = "";
    blank.clone = {
      id,
      kind: "clone",
      label: "Cloning…",
      line: "",
      percent: null,
      prompt: null,
      cancelling: false,
    };
    try {
      const path = await backend.cloneRepository(blank.id, id, url, parent, name);
      blank.clone = null;
      await openPath(path, [], blank);
      if (!openError.value) ws.notify("info", `Cloned ${name}.`);
    } catch (error) {
      const failure = toGitError(error);
      if (failure.kind === "cancelled") ws.notify("info", "Clone cancelled.");
      else blank.cloneError = failure.message;
    } finally {
      blank.clone = null;
    }
  }

  function clearRecents(): void {
    recentRepos.value = recents.clear();
  }

  function forgetRecent(path: string): void {
    recentRepos.value = recents.remove(path);
  }

  return {
    removeBlank,
    syncRepoOrder,
    placeTab,
    openPath,
    pickAndOpen,
    closeTab,
    activate,
    newTab,
    reorderTab,
    shiftTabBy,
    cloneRepository,
    clearRecents,
    forgetRecent,
    watchRepos,
  };
}
