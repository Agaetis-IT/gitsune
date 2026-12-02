import { ref } from "vue";

/** How the changes of the working tree are laid out: two lists, or one tree of folders. */
export type WorkingView = "zones" | "tree";

const KEY = "gitsune:working-view";

function read(): WorkingView {
  try {
    return localStorage.getItem(KEY) === "tree" ? "tree" : "zones";
  } catch {
    return "zones"; // Storage unavailable: the default.
  }
}

const view = ref<WorkingView>(read());

export function useWorkingView() {
  function setView(next: WorkingView): void {
    view.value = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Not kept for the next session.
    }
  }
  return { view, setView };
}
