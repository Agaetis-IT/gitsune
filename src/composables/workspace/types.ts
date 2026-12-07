import {
  type ActivityEntry,
  type AuthorCount,
  type BranchPr,
  type Area,
  type CheckoutTarget,
  type CommitDetail,
  type FileHistoryEntry,
  type FileChange,
  type GitErrorKind,
  type GraphRow,
  type MergeInfo,
  type ReflogEntry,
  type RebasePlan,
  type Worktree,
  type RangeCommit,
  type RefInfo,
  type RemoteUrl,
  type StashEntry,
  type Snapshot,
  type StatusEntry,
  type WorkingStatus,
} from "@/lib/api";
import { type GraphSource } from "@/lib/backend";
import { type HostedRepo } from "@/lib/remoteUrl";

/**
 * What the search box looks in: the messages, authors and ids (`messages`), or the content of
 * the diffs, as plain text (`content`, `git log -S`) or as a regular expression (`regex`, `-G`).
 */
export type SearchMode = "messages" | "content" | "regex";

export interface SearchState {
  query: string;
  /** Matching rows, newest first. */
  rows: number[];
  /** Number of matching commits (can exceed `rows.length`). */
  total: number;
  /** Index in `rows` of the current match, -1 when there is none. */
  current: number;
  loading: boolean;
  error: string;
  /** Incremented for each search so late answers can be ignored. */
  request: number;
}

export const emptySearch = (request: number): SearchState => ({
  query: "",
  rows: [],
  total: 0,
  current: -1,
  loading: false,
  error: "",
  request,
});

/** What the commit box holds. */
export interface CommitDraft {
  summary: string;
  body: string;
  amend: boolean;
  /** The message that was in the box before "amend" replaced it, to put back when unchecked. */
  beforeAmend: { summary: string; body: string } | null;
}

/** The last write that failed, for the panel that triggered it. */
export interface WriteError {
  kind: GitErrorKind;
  message: string;
  /** Files the error is about (those a checkout would overwrite). */
  files: string[];
}

/** A commit, as the target of a new branch or tag. */
export interface CommitTarget {
  id: string;
  /** What to call it to the user (a short id, or a branch name). */
  label: string;
}

/** The question the branch and tag dialogs ask. */
export type BranchDialog =
  /** A new working tree: the local branches free to take; `error` is what git said. */
  | { type: "createWorktree"; branches: string[]; branch: string | null; error: string | null }
  /** Remove a working tree; `error` is git's refusal (changes there), which `force` overrides. */
  | { type: "removeWorktree"; worktree: Worktree; error: string | null }
  /** Create a pull request from `branch`; `error` is what the host or the push said. */
  | {
      type: "createPullRequest";
      branch: string;
      remote: string;
      targets: string[];
      target: string;
      title: string;
      description: string;
      /** The branch is not on the remote, or the remote is at another commit. */
      needsPush: boolean;
      /** The branch has no counterpart on the remote yet, so the push makes it the upstream. */
      newOnRemote: boolean;
      error: string | null;
    }
  | { type: "createBranch"; start: CommitTarget | null }
  | { type: "renameBranch"; name: string }
  /** `unmerged` holds git's warning once it refused to delete a branch with unmerged commits. */
  /** `tracking` is the remote-tracking branch (origin/x) that may be removed with the branch. */
  | { type: "deleteBranch"; name: string; unmerged: string | null; tracking: string | null }
  /** The remotes of the repository, to add, rename, re-address or remove. */
  | { type: "remotes"; remotes: RemoteUrl[] }
  /** Push one tag (`null`: all of them) to `remote`, among `remotes`. */
  | { type: "pushTags"; tag: string | null; remotes: string[]; remote: string }
  | { type: "createTag"; target: CommitTarget | null }
  | { type: "deleteTag"; name: string }
  | { type: "upstream"; branch: string }
  /** A checkout would overwrite local changes: stash them, discard them, or give up. */
  | { type: "dirtyCheckout"; target: CheckoutTarget; files: string[]; message: string }
  /** Where to push; `reason` is why this question is asked (no upstream yet, push refused). */
  | {
      type: "push";
      remotes: string[];
      remote: string;
      branch: string;
      setUpstream: boolean;
      reason: string | null;
      /** The remote has commits we do not: pulling first, or forcing with a lease, are options. */
      canForce: boolean;
      /** What git said when it refused the last push (`! [rejected] …`). */
      rejection: string | null;
      /**
       * A force push was refused because the remote moved since the last fetch: the remote was
       * fetched again and these are its commits a new force push would drop. The dialog only
       * asks to force push or to abort.
       */
      overwritten: RangeCommit[] | null;
    }
  /** The branches diverged and git was not told how to reconcile them. */
  | { type: "pullStrategy"; message: string }
  | { type: "deleteRemoteBranch"; remote: string; branch: string }
  /** Put the changes of the working tree aside. */
  | { type: "stash" }
  | { type: "dropStash"; stash: StashEntry }
  /**
   * Move a branch (`branch`, null for a detached HEAD) to a commit: soft, mixed or hard. `choose`
   * lets the user pick another local branch.
   */
  | { type: "reset"; target: CommitTarget; branch: string | null; choose: boolean }
  /** Merge a branch into the current one; `info` is what the merge would do (when known). */
  | { type: "merge"; target: string; info: MergeInfo | null }
  /** Cancel the merge, cherry-pick, revert or rebase in progress: the work done so far is lost. */
  | { type: "abortOperation" }
  /** Rebase the current branch onto `onto`; `plan` lists what would be replayed (when known). */
  | { type: "rebase"; onto: string; plan: RebasePlan | null; interactive: boolean };

/** A fetch, pull, push or clone that is running. */
export interface RemoteOp {
  id: string;
  kind: "fetch" | "pull" | "push" | "deleteRemote" | "clone";
  /** What is happening, for the progress panel ("Pushing main…"). */
  label: string;
  /** The last line git printed. */
  line: string;
  /** 0 to 100 when git reports a percentage, otherwise `null`. */
  percent: number | null;
  /** A question git or ssh is waiting for an answer to. */
  prompt: { promptId: string; text: string } | null;
  cancelling: boolean;
}

/**
 * A tab with no repository yet: the place to open, clone or pick a recent repository. It becomes
 * the tab of the repository that is opened from it. It is not kept for the next session.
 */
export interface BlankTab {
  blank: true;
  id: string;
  name: string;
  /** The clone that is running from this tab. */
  clone: RemoteOp | null;
  /** Why the last clone failed. */
  cloneError: string;
}

/** What the tab bar shows. */
export type TabEntry = RepoTab | BlankTab;

/** A short message shown to the user, optionally with an action (Undo...). */
export interface Notice {
  id: number;
  kind: "info" | "error";
  text: string;
  action?: { label: string; run: () => void | Promise<void> };
}

export const emptyDraft = (): CommitDraft => ({
  summary: "",
  body: "",
  amend: false,
  beforeAmend: null,
});

/** One open repository. Only top-level properties are reactive (the graph data is large). */
export interface RepoTab {
  id: string;
  name: string;
  path: string;
  headBranch: string | null;
  /** Every ref of the repository, for the sidebar. */
  refs: RefInfo[];
  /** Full names of the refs hidden from the graph. */
  hidden: ReadonlySet<string>;
  source: GraphSource | null;
  loading: boolean;
  error: string;
  selected: number | null;
  selectedCommit: GraphRow | null;
  /**
   * The commit `selectedCommit` is compared with (the old side); `null` for the ordinary view
   * of one commit against its parent.
   */
  compareBase: GraphRow | null;
  /** The commits that changed one file, shown in a panel; `null` when the panel is closed. */
  fileHistory: {
    path: string;
    entries: FileHistoryEntry[];
    truncated: boolean;
    loading: boolean;
    error: string;
  } | null;
  /** A file to open once this commit is selected (from the history of a file). */
  pendingFile: { commitId: string; file: FileChange } | null;
  /** `selectedCommit` is compared with the working tree as it is now (staged or not). */
  compareWorktree: boolean;
  /** Incremented when the working tree changed during such a comparison: the diff is read again. */
  compareVersion: number;
  /** Vertical scroll of the graph, restored when coming back to the tab. */
  scrollTop: number;
  /** Incremented for each graph request so late answers can be ignored. */
  request: number;
  /** Message and files of the selected commit. */
  detail: CommitDetail | null;
  detailLoading: boolean;
  detailError: string;
  detailRequest: number;
  /** File whose diff is shown in place of the graph. */
  openFile: FileChange | null;
  /** Lane drawn in full while the others fade; `null` for no highlight. */
  highlightLane: number | null;
  search: SearchState;
  searchMode: SearchMode;
  /** The commit at the top of the view and how far it is scrolled, to keep the place on refresh. */
  topAnchor: { id: string; offset: number } | null;
  /** Where to put the view when the graph is replaced by a refresh; `null` goes back to the top. */
  anchor: { row: number; offset: number } | null;
  refreshing: boolean;
  /** Another change arrived while refreshing: refresh again once done. */
  refreshQueued: boolean;
  /** Changes in the index and the working tree (`null` until read, or without a working tree). */
  status: WorkingStatus | null;
  statusRefreshing: boolean;
  statusQueued: boolean;
  /** The working tree row is selected: the panel shows the changes and the commit box. */
  wip: boolean;
  draft: CommitDraft;
  /** The changed file whose diff is shown in place of the graph. */
  workDiff: { entry: StatusEntry; area: Area } | null;
  /** Incremented when the status changes while a working diff is open, to reload it. */
  workDiffVersion: number;
  readOnly: boolean;
  /** A write is running: buttons that write are disabled. */
  busy: boolean;
  writeError: WriteError | null;
  /** A commit needs `user.name` / `user.email`: the identity dialog is shown. */
  identityRequired: boolean;
  snapshots: Snapshot[];
  /** The positions HEAD went through, for the history panel. */
  reflog: ReflogEntry[];
  /** The hosting service of the first known remote, for ticket links. */
  hosted: HostedRepo | null;
  /** The open pull requests of the repository, by source branch (for the badges). */
  pullRequests: BranchPr[];
  /** The last refresh of the pull requests failed: what is shown may be out of date. */
  prStale: boolean;
  prLoading: boolean;
  /** The user is not signed in with the tool of the host: nothing can be asked of it. */
  prSignedOut: boolean;
  /** The authors of the repository, for the focus selector. */
  authors: AuthorCount[];
  /** The working trees of the repository (the main one first), for the sidebar. */
  worktrees: Worktree[];
  /** When the last automatic fetch ended (milliseconds since the Unix epoch, 0: never). */
  autoFetchedAt: number;
  autoFetching: boolean;
  /** Why the last automatic fetch failed (it never asks questions), `null` when it worked. */
  autoFetchError: string | null;
  /** The author the graph is focused on (`personKey` of the name), `null` for everyone. */
  focusAuthor: string | null;
  /** When the pull requests were last asked for (milliseconds since the Unix epoch). */
  prLoadedAt: number;
  activity: ActivityEntry[];
  /** The branch or tag dialog being shown, if any. */
  dialog: BranchDialog | null;
  /** The fetch, pull or push in progress, if any. */
  remote: RemoteOp | null;
  /** The stash list, most recent first. */
  stashes: StashEntry[];
  /** How many times the speed of `git status` was looked at (it is offered once at most). */
  speedChecks: number;
  /** The tip of the branch before a rebase that is still going on, for Undo once it ends. */
  rebaseBefore: string | null;
  /** The merge commit the user just made, so the graph can show the branch running into it. */
  lastMerge: string | null;
  /** The conflict resolver is open on this file (`""` before a file is chosen); `null` if closed. */
  resolverPath: string | null;
}

export type DiffMode = "unified" | "split";

export const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What to tell the user when a folder cannot be opened. */
export function describeOpenError(path: string, error: unknown): string {
  const text = message(error);
  return text.includes("cannot open repository")
    ? `${path} is not a git repository, or it cannot be read.`
    : text;
}
