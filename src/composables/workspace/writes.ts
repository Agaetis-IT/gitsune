import { type GitErrorKind, type WorkingStatus, toGitError } from "@/lib/api";
import type { RepoTab } from "./types";
import type { WorkspaceContext } from "./context";

/** Kinds of failure the panel that triggered the write shows itself, without a notice. */
export const INLINE_ERRORS: GitErrorKind[] = [
  "hookFailed",
  "signingFailed",
  "nothingToCommit",
  "needsIdentity",
  "invalidName",
  "alreadyExists",
  "wouldOverwriteChanges",
  "notFullyMerged",
  // The remote flows explain these themselves, with a dialog or a notice of their own.
  "noUpstream",
  "upstreamMismatch",
  "divergedBranches",
  "pushRejected",
  "conflict",
];

/** Running a write: read-only mode, the busy flag, and how failures are reported. */
export function createWrites(ctx: WorkspaceContext) {
  const { ws } = ctx;

  function handleWriteError(tab: RepoTab, error: unknown): void {
    const failure = toGitError(error);
    tab.writeError = { kind: failure.kind, message: failure.message, files: failure.files };
    if (failure.kind === "needsIdentity") tab.identityRequired = true;
    if (failure.kind === "staleHunk") void ws.refreshStatus(tab, true);
    if (failure.kind === "readOnly") tab.readOnly = true;
    if (failure.kind === "locked") return; // `write` offers to retry
    if (!INLINE_ERRORS.includes(failure.kind)) ws.notify("error", friendly(failure));
  }

  /** What git says, with a plain-language first sentence for the failures people meet often. */
  function friendly(failure: { kind: GitErrorKind; message: string }): string {
    switch (failure.kind) {
      case "authFailed":
        return `The remote refused the credentials. Check your login, token or SSH key. (${failure.message})`;
      case "unreachable":
        return `Cannot reach the remote. Check the network and the address of the remote. (${failure.message})`;
      default:
        return failure.message;
    }
  }

  /** Runs a write: refused at once in read-only mode, with failures reported. `null` on failure. */
  async function write<T>(tab: RepoTab, action: () => Promise<T>): Promise<T | null> {
    if (tab.readOnly) {
      handleWriteError(tab, { kind: "readOnly", message: "This repository is in read-only mode." });
      return null;
    }
    tab.busy = true;
    tab.writeError = null;
    try {
      return await action();
    } catch (error) {
      handleWriteError(tab, error);
      if (toGitError(error).kind === "locked") {
        // Another git process holds a lock: never remove it, offer to try again.
        ws.notify(
          "error",
          "Another git process is working in this repository (a lock file exists). Wait for it to finish, then try again. The app never deletes lock files.",
          { label: "Try again", run: () => void write(tab, action) },
        );
      }
      return null;
    } finally {
      tab.busy = false;
    }
  }

  async function writeStatus(tab: RepoTab, action: () => Promise<WorkingStatus>): Promise<void> {
    const status = await write(tab, action);
    if (status) ws.applyStatus(tab, status);
  }

  /** The failures the panels explain themselves are shown as a notice for these flows. */
  function reportInline(tab: RepoTab): void {
    const failure = tab.writeError;
    if (!failure || !INLINE_ERRORS.includes(failure.kind)) return;
    ws.notify(
      "error",
      failure.kind === "conflict" && failure.message.includes("stash")
        ? "Applying the stash conflicted. The files hold the conflict markers and the stash is kept."
        : failure.message,
    );
  }

  return {
    handleWriteError,
    friendly,
    write,
    writeStatus,
    reportInline,
  };
}
