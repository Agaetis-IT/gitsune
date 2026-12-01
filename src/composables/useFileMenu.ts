import { ref } from "vue";

/** The file whose context menu is open (the panels that list files set it, the app shows it). */
export const fileMenu = ref<{ path: string; x: number; y: number; untracked: boolean } | null>(
  null,
);

export function useFileMenu() {
  return {
    fileMenu,
    /** `untracked` offers to ignore the file. */
    openFileMenu: (path: string, event: MouseEvent, untracked = false) => {
      event.preventDefault();
      fileMenu.value = { path, x: event.clientX, y: event.clientY, untracked };
    },
    closeFileMenu: () => (fileMenu.value = null),
  };
}
