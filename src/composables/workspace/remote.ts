import {
  type AutoFetchResult,
  type PullStrategy,
  type PushOptions,
  type RangeCommit,
  type RemoteResult,
  type RemoteUrl,
  toGitError,
} from "@/lib/api";
import { dueForFetch } from "@/lib/autoFetch";
import { type WriteError, type RemoteOp, type BlankTab, type RepoTab, message } from "./types";
import type { WorkspaceContext } from "./context";

/** Fetch, pull and push, the remotes, pushing tags, and the automatic fetch. */
export function createRemote(ctx: WorkspaceContext) {
  const { backend, tabs, nextOpId, ws } = ctx;

  /** The same git message, whatever the phrase, tells a push that needs a pull first. */
  const BEHIND = /non-fast-forward|fetch first|stale info|behind/i;

  /** A `--force-with-lease` refused because the remote-tracking branch is out of date. */
  const STALE = /stale info/i;

  /** The lines of a refused push that say why (`! [rejected] main -> main (stale info)`). */
  function rejectionOf(message: string): string {
    const lines = message
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const refused = lines.filter((line) => line.startsWith("!"));
    return (refused.length ? refused : lines.slice(0, 1)).join("\n");
  }

  /**
   * Runs a fetch, pull or push: one at a time per repository, with progress and a cancel
   * button in the panel. Pull and push are writes (refused in read-only mode); a fetch only
   * moves remote-tracking refs, so it is allowed. `null` on failure, the cause in `writeError`.
   */
  async function runRemote(
    tab: RepoTab,
    kind: RemoteOp["kind"],
    label: string,
    action: (opId: string) => Promise<RemoteResult>,
  ): Promise<RemoteResult | null> {
    if (tab.remote) return null;
    if (tab.readOnly && kind !== "fetch") {
      ws.handleWriteError(tab, {
        kind: "readOnly",
        message: "This repository is in read-only mode.",
      });
      return null;
    }
    const id = nextOpId();
    tab.remote = { id, kind, label, line: "", percent: null, prompt: null, cancelling: false };
    tab.writeError = null;
    if (kind !== "fetch") tab.busy = true;
    try {
      const result = await action(id);
      ws.applyStatus(tab, result.status);
      return result;
    } catch (error) {
      const failure = toGitError(error);
      if (failure.kind === "cancelled") {
        tab.writeError = null;
        ws.notify("info", `${label.replace(/…$/, "")} cancelled.`);
      } else {
        ws.handleWriteError(tab, failure);
      }
      return null;
    } finally {
      tab.remote = null;
      if (kind !== "fetch") tab.busy = false;
    }
  }

  /** Errors the remote flows explain with a notice or a dialog of their own. */
  function remoteFailure(tab: RepoTab): WriteError | null {
    const failure = tab.writeError;
    if (failure?.kind === "wouldOverwriteChanges") ws.notify("error", failure.message);
    return failure;
  }

  /** Fetches; `prune` also drops the remote-tracking branches deleted on the remote (on by default). */
  async function fetchRemote(tab: RepoTab, remote: string | null = null, prune = true) {
    if (remote === null) {
      const remotes = await backend.remotes(tab.id).catch(() => null);
      if (remotes !== null && remotes.length === 0) {
        ws.notify("info", "This repository has no remote to fetch from.");
        return;
      }
    }
    const result = await runRemote(tab, "fetch", "Fetching…", (opId) =>
      backend.fetch(tab.id, opId, remote, prune),
    );
    if (result) {
      ws.notify(
        "info",
        result.summary.trim() ? "Fetched the remotes." : "Nothing new on the remotes.",
      );
      void ws.loadPullRequests(tab, true);
      void autoFetch(tab);
    }
  }

  async function pull(tab: RepoTab, strategy: PullStrategy | null = null): Promise<void> {
    const result = await runRemote(tab, "pull", "Pulling…", (opId) =>
      backend.pull(tab.id, opId, strategy),
    );
    if (result) {
      ws.closeDialog(tab);
      ws.notify(
        "info",
        /already up to date/i.test(result.summary)
          ? "Already up to date."
          : "Pulled the latest changes.",
      );
      void autoFetch(tab);
      return;
    }
    const failure = remoteFailure(tab);
    if (failure?.kind === "divergedBranches") {
      tab.dialog = { type: "pullStrategy", message: failure.message };
    } else if (failure?.kind === "noUpstream") {
      ws.notify(
        "error",
        "This branch has no upstream to pull from. Push it first, or set its upstream.",
      );
    } else if (failure?.kind === "conflict") {
      ws.notify(
        "error",
        "The pull stopped on conflicts: resolve them from the banner above the graph.",
      );
      void ws.refreshStatus(tab, true);
    }
  }

  async function openPushDialog(
    tab: RepoTab,
    branch: string | null,
    reason: string | null,
    canForce: boolean,
    remote: string | null = null,
    refused: { rejection?: string; overwritten?: RangeCommit[] } = {},
  ): Promise<void> {
    const remotes = await backend.remotes(tab.id).catch(() => [] as string[]);
    const name = branch ?? tab.headBranch ?? "";
    const chosen = remote ?? remoteOf(tab, name) ?? remotes[0] ?? "";
    tab.writeError = null;
    tab.dialog = {
      type: "push",
      remotes,
      remote: remotes.includes(chosen) ? chosen : (remotes[0] ?? ""),
      branch: name,
      setUpstream: reason !== null && !canForce,
      reason,
      canForce,
      rejection: refused.rejection ?? null,
      overwritten: refused.overwritten ?? null,
    };
  }

  /** The remote that has a branch of this name, as the graph knows it. */
  function remoteOf(tab: RepoTab, branch: string): string | null {
    const own = tab.refs.find((ref) => ref.kind === "remote" && ref.name.endsWith(`/${branch}`));
    return own ? own.name.slice(0, own.name.length - branch.length - 1) : null;
  }

  /**
   * A force push refused because the remote moved since the last fetch (`stale info`): fetch
   * the remote, then show the commits a force push would drop and ask again. Without this the
   * same refusal comes back on every try.
   */
  async function confirmStaleForce(tab: RepoTab, options: PushOptions, rejection: string) {
    const branch = options.branch ?? tab.headBranch ?? "";
    const remote = options.remote ?? remoteOf(tab, branch) ?? "origin";
    const fetched = await runRemote(tab, "fetch", `Fetching ${remote}…`, (opId) =>
      backend.fetch(tab.id, opId, remote, false),
    );
    if (!fetched) {
      ws.notify(
        "error",
        `Could not fetch ${remote}: ${tab.writeError?.message ?? "unknown error"}`,
      );
      return;
    }
    const overwritten = await backend
      .commitsBetween(tab.id, branch, `${remote}/${branch}`)
      .catch(() => [] as RangeCommit[]);
    await openPushDialog(
      tab,
      branch,
      `${remote}/${branch} changed since your last fetch. Gitsune fetched it again: a force push now replaces it with your branch.`,
      true,
      remote,
      { rejection, overwritten },
    );
  }

  /** Asks where to push the branch (the "Push…" menu entry). */
  const askPush = (tab: RepoTab, branch: string | null = null) =>
    openPushDialog(tab, branch, null, false);

  async function push(tab: RepoTab, options: Partial<PushOptions> = {}): Promise<void> {
    const full: PushOptions = {
      remote: options.remote ?? null,
      branch: options.branch ?? null,
      setUpstream: options.setUpstream ?? false,
      forceWithLease: options.forceWithLease ?? false,
    };
    const what = full.branch ?? tab.headBranch ?? "the branch";
    const result = await runRemote(tab, "push", `Pushing ${what}…`, (opId) =>
      backend.push(tab.id, opId, full),
    );
    if (result) {
      ws.closeDialog(tab);
      ws.notify(
        "info",
        /up-to-date/i.test(result.summary) ? "Everything is up to date." : `Pushed ${what}.`,
      );
      return;
    }
    const failure = remoteFailure(tab);
    if (failure?.kind === "noUpstream") {
      await openPushDialog(
        tab,
        full.branch,
        "This branch has no upstream yet: choose the remote to push it to.",
        false,
        full.remote,
      );
    } else if (failure?.kind === "upstreamMismatch") {
      // The branch tracks a branch of another name (a branch made from `origin/develop`, say).
      const upstream = tab.status?.upstream ?? null;
      const name = full.branch ?? tab.headBranch ?? "";
      const remote = full.remote ?? upstream?.split("/")[0] ?? null;
      await openPushDialog(
        tab,
        full.branch,
        `Its upstream${upstream ? ` (${upstream})` : ""} is a branch of another name, so git does not know where to push. Push it as ${remote ?? "the remote"}/${name} and track that branch from now on.`,
        false,
        remote,
      );
    } else if (failure?.kind === "pushRejected") {
      const rejection = rejectionOf(failure.message);
      if (full.forceWithLease && STALE.test(failure.message)) {
        await confirmStaleForce(tab, full, rejection);
      } else if (BEHIND.test(failure.message)) {
        await openPushDialog(
          tab,
          full.branch,
          "The remote has commits you do not have. Pull them first, or force push only if nobody else pushed since your last fetch.",
          true,
          full.remote,
          { rejection },
        );
      } else {
        ws.notify("error", failure.message);
      }
    }
  }

  /** Opens the dialog that lists the remotes and changes them. */
  async function askRemotes(tab: RepoTab): Promise<void> {
    const remotes = await backend.remoteUrls(tab.id).catch(() => []);
    ws.openDialog(tab, { type: "remotes", remotes });
  }

  /**
   * Applies a change of the remotes: the dialog shows the new list, and what depends on the
   * remotes (the pull request host, the remote-tracking branches of the graph) is read again.
   */
  async function changeRemotes(tab: RepoTab, action: () => Promise<RemoteUrl[]>): Promise<boolean> {
    const remotes = await ws.write(tab, action);
    if (!remotes) return false;
    if (tab.dialog?.type === "remotes") tab.dialog = { type: "remotes", remotes };
    void ws.loadHosted(tab);
    void ws.refreshGraph(tab);
    return true;
  }

  async function addRemote(
    tab: RepoTab,
    name: string,
    url: string,
    fetchAfter: boolean,
  ): Promise<boolean> {
    const added = await changeRemotes(tab, () =>
      backend.addRemote(tab.id, name.trim(), url.trim()),
    );
    if (added && fetchAfter) void fetchRemote(tab, name.trim());
    return added;
  }

  const renameRemote = (tab: RepoTab, name: string, newName: string): Promise<boolean> =>
    changeRemotes(tab, () => backend.renameRemote(tab.id, name, newName.trim()));

  const setRemoteUrl = (tab: RepoTab, name: string, url: string): Promise<boolean> =>
    changeRemotes(tab, () => backend.setRemoteUrl(tab.id, name, url.trim()));

  const removeRemote = (tab: RepoTab, name: string): Promise<boolean> =>
    changeRemotes(tab, () => backend.removeRemote(tab.id, name));

  /** Opens the dialog that sends a tag (`null`: every tag) to a remote. */
  async function askPushTags(tab: RepoTab, tag: string | null): Promise<void> {
    const remotes = await backend.remotes(tab.id).catch((): string[] => []);
    if (remotes.length === 0) {
      ws.notify("info", "This repository has no remote to push to.");
      return;
    }
    const remote = remotes.includes("origin") ? "origin" : remotes[0];
    ws.openDialog(tab, { type: "pushTags", tag, remotes, remote });
  }

  async function pushTags(tab: RepoTab, remote: string, tag: string | null): Promise<void> {
    const what = tag ?? "the tags";
    const result = await runRemote(tab, "push", `Pushing ${tag ?? "the tags"}…`, (opId) =>
      backend.pushTags(tab.id, opId, remote, tag),
    );
    if (result) {
      ws.closeDialog(tab);
      ws.notify(
        "info",
        /up-to-date/i.test(result.summary) ? "Everything is up to date." : `Pushed ${what}.`,
      );
      return;
    }
    // A tag the remote already has at another commit is refused, never forced.
    if (remoteFailure(tab)?.kind === "pushRejected") {
      ws.notify("error", tab.writeError?.message ?? "The remote refused the tag.");
    }
  }

  async function deleteRemoteBranch(tab: RepoTab, remote: string, branch: string): Promise<void> {
    const result = await runRemote(tab, "deleteRemote", `Deleting ${remote}/${branch}…`, (opId) =>
      backend.deleteRemoteBranch(tab.id, opId, remote, branch),
    );
    if (result) {
      ws.closeDialog(tab);
      ws.notify("info", `Deleted ${branch} on ${remote}.`);
    } else if (remoteFailure(tab)?.kind === "pushRejected") {
      ws.notify("error", tab.writeError?.message ?? "The remote refused the deletion.");
    }
  }

  /** Splits `origin/feature/x` into its remote and its branch (remote names have no slash). */
  const askDeleteRemoteBranch = (tab: RepoTab, remote: string, branch: string) =>
    ws.openDialog(tab, { type: "deleteRemoteBranch", remote, branch });

  /** The operation a tab is running: a remote operation, or the clone of a blank tab. */
  const operationOf = (tab: RepoTab | BlankTab): RemoteOp | null =>
    "blank" in tab ? tab.clone : tab.remote;

  function setOperation(tab: RepoTab | BlankTab, op: RemoteOp): void {
    if ("blank" in tab) tab.clone = op;
    else tab.remote = op;
  }

  async function cancelRemote(tab: RepoTab | BlankTab): Promise<void> {
    const op = operationOf(tab);
    if (!op || op.cancelling) return;
    setOperation(tab, { ...op, cancelling: true, prompt: null });
    await backend.cancelOperation(op.id).catch(() => {});
  }

  /** Answers the question git is waiting for; `null` refuses, which ends the operation. */
  async function answerPrompt(tab: RepoTab | BlankTab, answer: string | null): Promise<void> {
    const op = operationOf(tab);
    if (!op?.prompt) return;
    const { promptId } = op.prompt;
    setOperation(tab, { ...op, prompt: null });
    await backend.answerAskpass(op.id, promptId, answer).catch(() => {});
  }

  /**
   * Fetches in the background, never asking a question. A failure is only marked on the tab.
   * Returns what the fetch brought, `null` when it did not run or failed.
   */
  async function autoFetch(tab: RepoTab): Promise<AutoFetchResult | null> {
    if (tab.autoFetching || tab.remote !== null) return null;
    tab.autoFetching = true;
    try {
      const result = await backend.autoFetch(tab.id);
      tab.autoFetchError = null;
      if (result.updates.length > 0) void ws.refreshGraph(tab);
      return result;
    } catch (error) {
      tab.autoFetchError = message(error);
      return null;
    } finally {
      tab.autoFetching = false;
      tab.autoFetchedAt = Date.now();
    }
  }

  /** The repositories an automatic fetch is due for. */
  function autoFetchDue(minutes: number, now = Date.now()): RepoTab[] {
    return dueForFetch(
      tabs.value.map((tab) => ({
        tab,
        autoFetchedAt: tab.autoFetchedAt,
        autoFetching: tab.autoFetching,
        remoteBusy: tab.remote !== null,
        busy: tab.busy,
      })),
      minutes,
      now,
    ).map((entry) => entry.tab);
  }

  return {
    rejectionOf,
    runRemote,
    remoteFailure,
    fetchRemote,
    pull,
    openPushDialog,
    remoteOf,
    confirmStaleForce,
    askPush,
    push,
    askRemotes,
    changeRemotes,
    addRemote,
    renameRemote,
    setRemoteUrl,
    removeRemote,
    askPushTags,
    pushTags,
    deleteRemoteBranch,
    askDeleteRemoteBranch,
    operationOf,
    setOperation,
    cancelRemote,
    answerPrompt,
    autoFetch,
    autoFetchDue,
  };
}
