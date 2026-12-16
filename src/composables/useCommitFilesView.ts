import { ref } from "vue";

/** How the files of a commit are listed: one path per row, or a tree of folders. */
export type CommitFilesView = "path" | "tree";

const KEY = "gitsune:commit-files-view";

function read(): CommitFilesView {
  try {
    return localStorage.getItem(KEY) === "tree" ? "tree" : "path";
  } catch {
    return "path"; // Storage unavailable: the default.
  }
}

const view = ref<CommitFilesView>(read());

export function useCommitFilesView() {
  function setView(next: CommitFilesView): void {
    view.value = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Not kept for the next session.
    }
  }
  return { view, setView };
}
