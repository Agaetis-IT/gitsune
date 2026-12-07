import { type BranchDialog, type Notice, type RepoTab } from "./types";
import type { WorkspaceContext } from "./context";

/** Notices (short messages, some with an action) and the dialogs of a tab. */
export function createNotices(ctx: WorkspaceContext) {
  const { notices } = ctx;

  let noticeCount = 0;

  function dismissNotice(id: number): void {
    notices.value = notices.value.filter((notice) => notice.id !== id);
  }

  function notify(kind: Notice["kind"], text: string, action?: Notice["action"]): number {
    const id = ++noticeCount;
    notices.value = [...notices.value, { id, kind, text, action }];
    setTimeout(() => dismissNotice(id), kind === "error" ? 12000 : 9000);
    return id;
  }

  const openDialog = (tab: RepoTab, dialog: BranchDialog): void => {
    tab.writeError = null;
    tab.dialog = dialog;
  };

  const closeDialog = (tab: RepoTab): void => {
    tab.dialog = null;
    tab.writeError = null;
  };

  return {
    dismissNotice,
    notify,
    openDialog,
    closeDialog,
  };
}
