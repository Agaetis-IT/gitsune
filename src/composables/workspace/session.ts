import { watch } from "vue";
import { type Session } from "@/lib/session";
import type { WorkspaceContext } from "./context";

/** The session: the tabs come back at the next start. */
export function createSession(ctx: WorkspaceContext) {
  const { sessionStore, tabs, activeId, openError, active, ws } = ctx;

  /** Set while the tabs of the last session are reopened, so a partial state is not saved. */
  let restoring = false;

  const currentSession = (): Session => ({
    paths: tabs.value.map((tab) => tab.path),
    active: active.value?.path ?? null,
    hidden: Object.fromEntries(
      tabs.value.filter((tab) => tab.hidden.size > 0).map((tab) => [tab.path, [...tab.hidden]]),
    ),
  });

  watch(
    () => JSON.stringify(currentSession()),
    () => {
      if (!restoring) sessionStore.write(currentSession());
    },
    { flush: "sync" },
  );

  /**
   * Reopens the tabs of the last session, with the branches they hid, and shows the tab that
   * was shown. A repository that cannot be opened any more is left out, with one notice.
   */
  async function restoreSession(): Promise<void> {
    const session = sessionStore.read();
    if (session.paths.length === 0) return;
    restoring = true;
    const missing: string[] = [];
    try {
      for (const path of session.paths) {
        await ws.openPath(path, session.hidden[path] ?? []);
        if (openError.value) missing.push(path.split("/").filter(Boolean).pop() ?? path);
      }
      openError.value = "";
      const shown = tabs.value.find((tab) => tab.path === session.active);
      if (shown) activeId.value = shown.id;
    } finally {
      restoring = false;
      sessionStore.write(currentSession());
    }
    if (missing.length > 0) {
      ws.notify(
        "error",
        `${missing.length === 1 ? "1 repository" : `${missing.length} repositories`} could not be reopened: ${missing.join(", ")}.`,
      );
    }
  }

  return {
    currentSession,
    restoreSession,
  };
}
