import { type PrDetails, type RangeCommit } from "@/lib/api";
import {
  createPullRequestUrl,
  type HostedRepo,
  pickHostedRepo,
  pullRequestUrl,
  repoLabel,
} from "@/lib/remoteUrl";
import { pullRequestDescription, pullRequestTitle } from "@/lib/pullRequestText";
import { ticketUrl } from "@/lib/tickets";
import { type RepoTab, message } from "./types";
import type { WorkspaceContext } from "./context";

/** Pull requests and tickets on GitHub, GitLab and Azure DevOps. */
export function createHosting(ctx: WorkspaceContext) {
  const { backend, ws } = ctx;

  /**
   * Opens the pull request of a branch in the browser: the open one when the host says there is
   * one (it needs a token), otherwise the page that starts one. A failed lookup is reported and
   * the page that starts one is opened anyway.
   */
  async function openPullRequest(tab: RepoTab, branch: string): Promise<void> {
    const remotes = await backend.remoteUrls(tab.id).catch(() => []);
    const hosted = pickHostedRepo(remotes);
    if (!hosted) {
      ws.notify(
        "error",
        "No remote of this repository is on GitHub or Azure DevOps: there is no pull request page to open.",
      );
      return;
    }
    let url = createPullRequestUrl(hosted.repo, branch);
    try {
      const lookup = await backend.findPullRequest(hosted.repo, branch);
      if (lookup.state === "found") {
        url = pullRequestUrl(hosted.repo, lookup.id);
        ws.notify("info", `Pull request ${lookup.id}: ${lookup.title}`);
      }
    } catch (error) {
      ws.notify("error", `${message(error)} Opening the page to create one instead.`);
    }
    try {
      await backend.openExternal(url);
    } catch (error) {
      ws.notify("error", message(error));
    }
  }

  /** Reads which hosting service the remotes are on (ticket links need it). */
  async function loadHosted(tab: RepoTab): Promise<void> {
    const remotes = await backend.remoteUrls(tab.id).catch(() => []);
    tab.hosted = pickHostedRepo(remotes)?.repo ?? null;
  }

  /** One notice per repository and session for a failed read of the pull requests, so a bad network is not noisy. */
  const prErrorShown = new Set<string>();

  /**
   * Reads the open pull requests with their review and build state. Asked at most every 30
   * seconds unless `force`; without a sign-in nothing is shown; a failure keeps what was
   * shown, marked as out of date.
   */
  async function loadPullRequests(tab: RepoTab, force = false): Promise<void> {
    if (tab.prLoading || (!force && Date.now() - tab.prLoadedAt < 30_000)) return;
    if (!tab.hosted) await loadHosted(tab);
    const hosted = tab.hosted;
    if (!hosted) {
      tab.pullRequests = [];
      return;
    }
    tab.prLoading = true;
    try {
      const list = await backend.listPullRequests(hosted);
      tab.pullRequests = list.state === "listed" ? list.items : [];
      tab.prSignedOut = list.state === "signedOut";
      tab.prStale = false;
    } catch (error) {
      tab.prStale = tab.pullRequests.length > 0;
      const label = repoLabel(hosted);
      if (!prErrorShown.has(label)) {
        prErrorShown.add(label);
        ws.notify("error", `Pull request status of ${label}: ${message(error)}`);
      }
    } finally {
      tab.prLoading = false;
      tab.prLoadedAt = Date.now();
    }
  }

  /**
   * What "pull request" does for a branch: open the one that exists; otherwise ask for the text
   * of a new one and create it here (the user is signed in with the tool of the host), or open the
   * page of the host that starts one. With a `target` (the branch of a commit the user chose) a
   * new pull request into it is asked for, whatever pull requests the branch already has.
   */
  async function pullRequestAction(tab: RepoTab, branch: string, target?: string): Promise<void> {
    if (!tab.hosted) await loadHosted(tab);
    if (tab.prLoadedAt === 0) await loadPullRequests(tab);
    const existing = target ? undefined : tab.pullRequests.find((pr) => pr.branch === branch);
    if (existing) return openPullRequestPage(tab, existing.id);
    if (!tab.hosted || tab.prSignedOut || tab.readOnly) return openPullRequest(tab, branch);
    return askCreatePullRequest(tab, branch, tab.hosted, target);
  }

  /** Opens the dialog of a new pull request with the target, the title and the text filled in. */
  async function askCreatePullRequest(
    tab: RepoTab,
    branch: string,
    hosted: HostedRepo,
    chosen?: string,
  ): Promise<void> {
    const remotes = await backend.remoteUrls(tab.id).catch(() => []);
    const remote = pickHostedRepo(remotes)?.remote ?? remotes[0]?.name ?? "origin";
    const prefix = `${remote}/`;
    const targets = tab.refs
      .filter((ref) => ref.kind === "remote" && ref.name.startsWith(prefix))
      .map((ref) => ref.name.slice(prefix.length))
      .filter((name) => name !== "HEAD" && name !== branch);
    const asked = await backend.defaultBranch(hosted).catch(() => null);
    // The usual targets that exist, the default branch of the host first.
    const candidates = (chosen ? [chosen] : [asked, "main", "master", "develop"]).filter(
      (name, index, all): name is string =>
        !!name && name !== branch && targets.includes(name) && all.indexOf(name) === index,
    );
    // The branch is meant for the target it is closest to: `develop` rather than `main` when
    // the work started there, even if `main` is the default branch of the host.
    const ahead = await Promise.all(
      candidates.map(async (name) => ({
        name,
        commits: await backend.commitsBetween(tab.id, `${prefix}${name}`, branch).catch(() => null),
      })),
    );
    let closest: { name: string; commits: RangeCommit[] } | null = null;
    for (const entry of ahead) {
      if (entry.commits && (!closest || entry.commits.length < closest.commits.length)) {
        closest = { name: entry.name, commits: entry.commits };
      }
    }
    const target = closest?.name ?? chosen ?? targets[0] ?? asked ?? "main";
    const commits =
      closest?.commits ??
      (await backend.commitsBetween(tab.id, `${prefix}${target}`, branch).catch(() => []));
    const local = tab.refs.find((ref) => ref.kind === "local" && ref.name === branch);
    const onRemote = tab.refs.find(
      (ref) => ref.kind === "remote" && ref.name === `${prefix}${branch}`,
    );
    tab.writeError = null;
    tab.dialog = {
      type: "createPullRequest",
      branch,
      remote,
      targets: targets.includes(target) ? targets : [target, ...targets],
      target,
      title: pullRequestTitle(branch, commits, hosted),
      description: pullRequestDescription(branch, hosted),
      needsPush: !onRemote || (!!local && onRemote.target !== local.target),
      newOnRemote: !onRemote,
      error: null,
    };
  }

  /**
   * The title and the description for another target of the open pull request dialog: the
   * commits to list are the ones the new target does not have. `null` when they cannot be read.
   */
  async function describePullRequest(
    tab: RepoTab,
    target: string,
  ): Promise<{ title: string; description: string } | null> {
    const dialog = tab.dialog;
    const hosted = tab.hosted;
    if (dialog?.type !== "createPullRequest" || !hosted) return null;
    const commits = await backend
      .commitsBetween(tab.id, `${dialog.remote}/${target}`, dialog.branch)
      .catch(() => null);
    if (!commits) return null;
    return {
      title: pullRequestTitle(dialog.branch, commits, hosted),
      description: pullRequestDescription(dialog.branch, hosted),
    };
  }

  /**
   * Creates the pull request, pushing the branch first when asked. A refusal (of the push or of
   * the host) stays in the dialog so the text is not lost.
   */
  async function createPullRequest(
    tab: RepoTab,
    form: {
      target: string;
      title: string;
      description: string;
      draft: boolean;
      push: boolean;
      /** Open the new pull request in the browser. */
      open: boolean;
    },
  ): Promise<void> {
    const dialog = tab.dialog;
    const hosted = tab.hosted;
    if (dialog?.type !== "createPullRequest" || !hosted || tab.busy) return;
    const fail = (error: string) => {
      if (tab.dialog === dialog) tab.dialog = { ...dialog, error };
    };
    if (form.push) {
      const pushed = await ws.runRemote(tab, "push", `Pushing ${dialog.branch}…`, (opId) =>
        backend.push(tab.id, opId, {
          remote: dialog.remote,
          branch: dialog.branch,
          setUpstream: dialog.newOnRemote,
          forceWithLease: false,
        }),
      );
      if (!pushed) {
        const failure = tab.writeError;
        tab.writeError = null;
        return fail(`The push failed: ${failure?.message ?? "see the activity log."}`);
      }
    }
    tab.busy = true;
    try {
      const id = await backend.createPullRequest(hosted, {
        source: dialog.branch,
        target: form.target,
        title: form.title.trim(),
        description: form.description.trim(),
        draft: form.draft,
      });
      ws.closeDialog(tab);
      ws.notify("info", `Created pull request ${id}.`);
      void loadPullRequests(tab, true);
      if (form.open) await backend.openExternal(pullRequestUrl(hosted, id)).catch(() => {});
    } catch (error) {
      fail(message(error));
    } finally {
      tab.busy = false;
    }
  }

  /**
   * The reviewers and checks of one pull request, read when the user opens them (GitHub and
   * Azure DevOps).
   */
  async function pullRequestDetails(tab: RepoTab, id: number): Promise<PrDetails> {
    if (!tab.hosted) await loadHosted(tab);
    if (!tab.hosted) throw new Error("This repository is not on a known host.");
    return backend.pullRequestDetails(tab.hosted, id);
  }

  /** Opens a pull request, from its number, in the browser. */
  async function openPullRequestPage(tab: RepoTab, id: number): Promise<void> {
    if (!tab.hosted) return;
    try {
      await backend.openExternal(pullRequestUrl(tab.hosted, id));
    } catch (error) {
      ws.notify("error", message(error));
    }
  }

  /** Opens a ticket of the hosting service in the browser. */
  async function openTicket(tab: RepoTab, ticket: string): Promise<void> {
    if (!tab.hosted) await loadHosted(tab);
    if (!tab.hosted) {
      ws.notify(
        "error",
        "No remote of this repository is on a known host: there is no ticket page.",
      );
      return;
    }
    try {
      await backend.openExternal(ticketUrl(tab.hosted, ticket));
    } catch (error) {
      ws.notify("error", message(error));
    }
  }

  return {
    openPullRequest,
    loadHosted,
    loadPullRequests,
    pullRequestAction,
    askCreatePullRequest,
    describePullRequest,
    createPullRequest,
    pullRequestDetails,
    openPullRequestPage,
    openTicket,
  };
}
