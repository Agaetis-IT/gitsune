import { ticketFromBranch, ticketPrefix } from "@/lib/tickets";
import { type CommitDraft, type RepoTab, emptyDraft } from "./types";
import type { WorkspaceContext } from "./context";

/** The commit box: the draft, committing and amending, the identity, the ticket prefill. */
export function createCommit(ctx: WorkspaceContext) {
  const { backend, ticketPrefill, ws } = ctx;

  /** What the last prefill wrote, per tab: it can be replaced when the branch changes. */
  const prefilled = new Map<string, string>();

  /** Changes the summary or the description in the commit box. */
  const updateDraft = (
    tab: RepoTab,
    patch: Partial<Pick<CommitDraft, "summary" | "body">>,
  ): void => {
    tab.draft = { ...tab.draft, ...patch };
  };

  /** Commits the staged changes (or amends the last commit) with the message in the draft. */
  async function commit(tab: RepoTab): Promise<void> {
    const { summary, body, amend } = tab.draft;
    const result = await ws.write(tab, () => backend.commit(tab.id, summary, body, amend));
    if (!result) return;
    ws.applyStatus(tab, result.status);
    tab.draft = emptyDraft();
    prefilled.delete(tab.id);
    prefillTicket(tab);
    const short = result.id.slice(0, 7);
    ws.notify("info", `${amend ? "Amended" : "Committed"} ${short}.`, {
      label: "Undo",
      run: () => undoLastCommit(tab, result.before, result.id),
    });
  }

  async function undoLastCommit(tab: RepoTab, before: string | null, after: string): Promise<void> {
    await ws.writeStatus(tab, () => backend.undoCommit(tab.id, before, after));
    if (!tab.writeError) ws.notify("info", "Commit undone: its changes are staged again.");
  }

  /** Turns "amend" on (filling the box with the last message) or off (putting back the draft). */
  async function setAmend(tab: RepoTab, amend: boolean): Promise<void> {
    if (amend === tab.draft.amend) return;
    if (!amend) {
      const saved = tab.draft.beforeAmend ?? { summary: "", body: "" };
      tab.draft = { ...saved, amend: false, beforeAmend: null };
      return;
    }
    const head = tab.status?.head;
    const beforeAmend = { summary: tab.draft.summary, body: tab.draft.body };
    let { summary, body } = beforeAmend;
    if (head) {
      try {
        const message = (await backend.commitDetail(tab.id, head)).message;
        const newline = message.indexOf("\n");
        summary = newline === -1 ? message : message.slice(0, newline);
        body = newline === -1 ? "" : message.slice(newline + 1).trim();
      } catch (error) {
        ws.handleWriteError(tab, error);
        return;
      }
    }
    tab.draft = { summary, body, amend: true, beforeAmend };
  }

  /** Saves the identity asked for by a commit, then tries the commit again. */
  async function submitIdentity(
    tab: RepoTab,
    name: string,
    email: string,
    global: boolean,
  ): Promise<void> {
    const identity = await ws.write(tab, () => backend.setIdentity(tab.id, name, email, global));
    if (!identity) return;
    tab.identityRequired = false;
    if (tab.draft.summary.trim()) await commit(tab);
  }

  const cancelIdentity = (tab: RepoTab): void => {
    tab.identityRequired = false;
    tab.writeError = null;
  };

  /**
   * Starts the summary with the ticket of the branch (`AB#5310 `) when the box is empty. A text
   * the user wrote, an amend and a branch without a ticket are left alone.
   */
  function prefillTicket(tab: RepoTab): void {
    const previous = prefilled.get(tab.id);
    const { summary, body, amend } = tab.draft;
    if (!ticketPrefill.value || amend || !tab.hosted || !tab.headBranch) return;
    const ticket = ticketFromBranch(tab.headBranch);
    const untouched = summary.trim() === "" || summary === previous;
    if (!untouched || body.trim() !== "") return;
    if (!ticket) {
      if (previous !== undefined && summary === previous) updateDraft(tab, { summary: "" });
      prefilled.delete(tab.id);
      return;
    }
    const text = `${ticketPrefix(tab.hosted)}${ticket} `;
    prefilled.set(tab.id, text);
    if (summary !== text) updateDraft(tab, { summary: text });
  }

  return {
    updateDraft,
    commit,
    undoLastCommit,
    setAmend,
    submitIdentity,
    cancelIdentity,
    prefillTicket,
  };
}
