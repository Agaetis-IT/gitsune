import { type GraphRow, type RefKind } from "@/lib/api";
import { refsOfBranch } from "@/lib/branchRefs";
import { personKey } from "@/lib/metro/people";
import { type RepoTab, message } from "./types";
import type { WorkspaceContext } from "./context";

/** The graph of a tab: loading, refreshing in place, hidden refs, highlight and author focus. */
export function createGraph(ctx: WorkspaceContext) {
  const { backend, tabs, ws } = ctx;

  async function loadGraph(tab: RepoTab): Promise<void> {
    const request = ++tab.request;
    tab.loading = true;
    tab.error = "";
    try {
      const source = await backend.graph(tab.id, [...tab.hidden]);
      if (request !== tab.request) return;
      tab.source = source;
      ws.clearSelection(tab);
      tab.highlightLane = null;
      tab.anchor = null;
      tab.scrollTop = 0;
      // Rows changed: look for the same words in the new graph.
      if (tab.search.query.trim()) void ws.search(tab, tab.search.query);
    } catch (error) {
      if (request !== tab.request) return;
      tab.error = message(error);
    } finally {
      if (request === tab.request) tab.loading = false;
    }
  }

  /**
   * Brings a tab up to date after the repository changed behind our back (commit, fetch,
   * checkout...), keeping the place in the history: the commit at the top of the view stays
   * there (unless the view was at the very top, which then shows the newest commits), and the
   * selected commit, its details, the open diff and the highlighted branch follow it.
   * Changes arriving meanwhile are grouped into one more refresh.
   */
  async function refreshGraph(tab: RepoTab): Promise<void> {
    if (tab.refreshing) {
      tab.refreshQueued = true;
      return;
    }
    tab.refreshing = true;
    try {
      do {
        tab.refreshQueued = false;
        await refreshOnce(tab);
      } while (tab.refreshQueued && tabs.value.includes(tab));
    } finally {
      tab.refreshing = false;
    }
  }

  async function refreshOnce(tab: RepoTab): Promise<void> {
    void ws.loadStashes(tab);
    void ws.loadWorktrees(tab);
    const request = ++tab.request;
    const selectedId = tab.selectedCommit?.id ?? null;
    const top = tab.topAnchor;
    const atTop = tab.scrollTop <= 1;
    const highlighted =
      tab.highlightLane === null ? undefined : tab.source?.meta.lanes[tab.highlightLane];
    tab.loading = true;
    try {
      const [source, refs] = await Promise.all([
        backend.graph(tab.id, [...tab.hidden]),
        backend.refs(tab.id),
      ]);
      if (request !== tab.request) return;

      const baseId = tab.compareBase?.id ?? null;
      const wanted = [selectedId, top?.id, baseId].filter((id): id is string => !!id);
      const found = wanted.length > 0 ? await backend.locate(tab.id, wanted) : [];
      if (request !== tab.request) return;
      const rowOf = (id: string | null | undefined): number | null => {
        const at = id ? wanted.indexOf(id) : -1;
        return at === -1 ? null : (found[at] ?? null);
      };
      const selectedRow = rowOf(selectedId);
      const topRow = rowOf(top?.id);

      // The selected row now has a new number: read it again for its current refs.
      let fresh: GraphRow | null = null;
      if (selectedRow !== null) {
        fresh = (await source.fetchPage(selectedRow, 1)).rows[0] ?? null;
        if (request !== tab.request) return;
      }

      tab.refs = refs;
      // The branch checked out changes with a checkout, a rename or a deletion.
      tab.headBranch = refs.find((ref) => ref.kind === "local" && ref.isHead)?.name ?? null;
      tab.source = source;
      if (atTop) tab.anchor = { row: 0, offset: 0 };
      else if (topRow !== null && top) tab.anchor = { row: topRow, offset: top.offset };
      else tab.anchor = { row: selectedRow ?? 0, offset: 0 };

      if (selectedRow !== null && fresh?.id === selectedId) {
        tab.selected = selectedRow;
        tab.selectedCommit = fresh;
        // The commit compared with moved too; gone from the graph, the comparison ends.
        const baseRow = rowOf(baseId);
        if (tab.compareBase && baseRow !== null) {
          tab.compareBase = { ...tab.compareBase, row: baseRow };
        } else if (tab.compareBase) {
          ws.endCompare(tab);
        }
      } else if (tab.selected !== null) {
        ws.clearSelection(tab); // the commit is gone from the graph (or was never known)
      }

      // Lane numbers changed: find the highlighted branch again by name.
      tab.highlightLane =
        highlighted === undefined
          ? null
          : (source.meta.lanes.find(
              (l) => l.name === highlighted.name && l.kind === highlighted.kind,
            )?.id ?? null);
      tab.error = "";
      if (tab.search.query.trim()) void ws.search(tab, tab.search.query);
      void ws.refreshStatus(tab); // the branch or HEAD may have moved
    } catch (error) {
      if (request === tab.request) tab.error = message(error);
    } finally {
      if (request === tab.request) tab.loading = false;
    }
  }

  async function setHidden(tab: RepoTab, fullNames: string[], hide: boolean): Promise<void> {
    const next = new Set(tab.hidden);
    for (const name of fullNames) {
      if (hide) next.add(name);
      else next.delete(name);
    }
    tab.hidden = next;
    await loadGraph(tab);
  }

  /** Shows every hidden ref again. */
  const showAllRefs = (tab: RepoTab): Promise<void> => setHidden(tab, [...tab.hidden], false);

  const toggleRef = (tab: RepoTab, fullName: string) =>
    setHidden(tab, [fullName], !tab.hidden.has(fullName));

  /** Hides a group of refs (a folder of the sidebar), or shows them when all are hidden. */
  function toggleRefs(tab: RepoTab, fullNames: string[]): Promise<void> {
    if (fullNames.length === 0) return Promise.resolve();
    return setHidden(tab, fullNames, !fullNames.every((name) => tab.hidden.has(name)));
  }

  /** Hides a whole kind of refs, or shows it again when everything of that kind is hidden. */
  function toggleKind(tab: RepoTab, kind: RefKind): Promise<void> {
    const names = tab.refs.filter((ref) => ref.kind === kind).map((ref) => ref.fullName);
    const allHidden = names.every((name) => tab.hidden.has(name));
    return setHidden(tab, names, !allHidden);
  }

  async function loadAuthors(tab: RepoTab): Promise<void> {
    try {
      tab.authors = await backend.authors(tab.id);
    } catch {
      tab.authors = [];
    }
  }

  /** Fades everything but the commits of an author (`null` brings everyone back). */
  function setFocusAuthor(tab: RepoTab, author: string | null): void {
    tab.focusAuthor = author === null || author === "" ? null : personKey(author);
  }

  /** Highlights a lane, or removes the highlight if it is already the highlighted one. */
  const toggleHighlight = (tab: RepoTab, lane: number): void => {
    tab.highlightLane = tab.highlightLane === lane ? null : lane;
  };

  const clearHighlight = (tab: RepoTab): void => {
    tab.highlightLane = null;
  };

  /** Hides the branch of a lane: its local branch and the remote-tracking ones. */
  function hideBranch(tab: RepoTab, laneName: string): Promise<void> {
    const names = refsOfBranch(tab.refs, laneName).map((ref) => ref.fullName);
    return names.length > 0 ? setHidden(tab, names, true) : Promise.resolve();
  }

  return {
    loadGraph,
    refreshGraph,
    refreshOnce,
    setHidden,
    showAllRefs,
    toggleRef,
    toggleRefs,
    toggleKind,
    hideBranch,
    toggleHighlight,
    clearHighlight,
    loadAuthors,
    setFocusAuthor,
  };
}
