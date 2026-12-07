import { MAX_SEARCH_RESULTS } from "@/lib/api";
import { type SearchMode, type RepoTab, emptySearch, message } from "./types";
import type { WorkspaceContext } from "./context";

/** The commit search of a tab. */
export function createSearch(ctx: WorkspaceContext) {
  const { backend } = ctx;

  /** Searches the commits of the tab's graph; results are kept in `tab.search`. */
  async function search(tab: RepoTab, query: string): Promise<void> {
    const request = tab.search.request + 1;
    if (!query.trim()) {
      tab.search = emptySearch(request);
      return;
    }
    tab.search = { ...tab.search, query, loading: true, error: "", request };
    try {
      const result =
        tab.searchMode === "messages"
          ? await backend.search(tab.id, query, MAX_SEARCH_RESULTS)
          : await backend.searchContent(
              tab.id,
              query,
              tab.searchMode === "regex",
              MAX_SEARCH_RESULTS,
            );
      if (request !== tab.search.request) return;
      tab.search = {
        query,
        rows: result.rows,
        total: result.total,
        current: result.rows.length > 0 ? 0 : -1,
        loading: false,
        error: "",
        request,
      };
    } catch (error) {
      if (request !== tab.search.request) return;
      tab.search = { ...emptySearch(request), query, error: message(error) };
    }
  }

  /**
   * Changes what the search looks in, and searches again: for `text` (what the box holds, which
   * may not have been searched yet), or else the last query.
   */
  async function setSearchMode(
    tab: RepoTab,
    mode: SearchMode,
    text: string = tab.search.query,
  ): Promise<void> {
    if (tab.searchMode === mode && text === tab.search.query) return;
    tab.searchMode = mode;
    if (text.trim()) await search(tab, text);
    else clearSearch(tab);
  }

  /** Moves to the next (or previous) match; returns its row, `null` when there is none. */
  function stepMatch(tab: RepoTab, delta: 1 | -1): number | null {
    const { rows, current } = tab.search;
    if (rows.length === 0) return null;
    const next = current < 0 ? 0 : (current + delta + rows.length) % rows.length;
    tab.search = { ...tab.search, current: next };
    return rows[next];
  }

  const clearSearch = (tab: RepoTab): void => {
    tab.search = emptySearch(tab.search.request + 1);
  };

  return {
    search,
    setSearchMode,
    stepMatch,
    clearSearch,
  };
}
