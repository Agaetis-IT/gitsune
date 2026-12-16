<script setup lang="ts">
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Crosshair,
  Ellipsis,
  Lock,
  RefreshCw,
  Search,
  X,
} from "@lucide/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import BranchDialogs from "@/components/BranchDialogs.vue";
import ContextMenu from "@/components/ContextMenu.vue";
import { useGeneralSettings } from "@/composables/useGeneralSettings";
import CommandPalette from "@/components/CommandPalette.vue";
import ActivityPanel from "@/components/ActivityPanel.vue";
import FileHistoryPanel from "@/components/FileHistoryPanel.vue";
import HistoryPanel from "@/components/HistoryPanel.vue";
import CommitPanel from "@/components/CommitPanel.vue";
import DiffView from "@/components/DiffView.vue";
import IdentityDialog from "@/components/IdentityDialog.vue";
import LanePopover from "@/components/LanePopover.vue";
import PrChecksPopover from "@/components/PrChecksPopover.vue";
import SettingsButton from "@/components/SettingsButton.vue";
import SettingsDialog from "@/components/SettingsDialog.vue";
import DiagnosticsDialog from "@/components/DiagnosticsDialog.vue";
import UpdateDialog from "@/components/UpdateDialog.vue";
import ConflictResolver from "@/components/ConflictResolver.vue";
import HistoryDialogs from "@/components/HistoryDialogs.vue";
import MergeDialogs from "@/components/MergeDialogs.vue";
import NoticeHost from "@/components/NoticeHost.vue";
import TruncationTip from "@/components/TruncationTip.vue";
import RebaseDialog from "@/components/RebaseDialog.vue";
import OperationBanner from "@/components/OperationBanner.vue";
import RemoteDialogs from "@/components/RemoteDialogs.vue";
import RemotesDialog from "@/components/RemotesDialog.vue";
import RemoteStatus from "@/components/RemoteStatus.vue";
import MetroGraph, { type GraphContextTarget } from "@/components/graph/MetroGraph.vue";
import WorktreeDialogs from "@/components/WorktreeDialogs.vue";
import PullRequestDialog from "@/components/PullRequestDialog.vue";
import RepoSidebar from "@/components/RepoSidebar.vue";
import SearchBar from "@/components/SearchBar.vue";
import TabBar from "@/components/TabBar.vue";
import { Button } from "@/components/ui/button";
import WelcomeScreen from "@/components/WelcomeScreen.vue";
import WorkingPanel from "@/components/WorkingPanel.vue";
import { useGraphSettings } from "@/composables/useGraphSettings";
import { useDiagnostics } from "@/composables/useDiagnostics";
import { useUpdates } from "@/composables/useUpdates";
import { useFileMenu } from "@/composables/useFileMenu";
import { useIntegrations } from "@/composables/useIntegrations";
import { usePlatform } from "@/composables/usePlatform";
import { type AppMenuState, buildMenuModel, parseMenuAction } from "@/lib/appMenu";
import { revealInFinder } from "@/lib/api";
import { hasNativeMenu, setNativeMenu } from "@/lib/nativeMenu";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSettings } from "@/composables/useSettings";
import { type SearchMode, useWorkspace } from "@/composables/useWorkspace";
import type {
  FileChange,
  GraphRow,
  Lane,
  RefInfo,
  StashEntry,
  StatusEntry,
  Worktree,
} from "@/lib/api";
import {
  commitMenu,
  laneMenu,
  type MenuItem,
  pullRequestTargetOf,
  refMenu,
  worktreeMenu,
} from "@/lib/menus";
import { personKey } from "@/lib/metro/people";
import { describeUpdates, headUpdate } from "@/lib/autoFetch";
import { ignoreChoices } from "@/lib/gitignore";
import { paletteEntries, remember } from "@/lib/commandPalette";
import { ensureNotificationPermission, sendDesktopNotification } from "@/lib/desktopNotify";
import { prBadges } from "@/lib/prStatus";
import { ticketFromBranch } from "@/lib/tickets";
import { refsOfBranch } from "@/lib/branchRefs";
import { headSide as headSideOf, pickCheckoutRef } from "@/lib/navigation";
import type { WipRow } from "@/lib/metro/draw";

const workspace = useWorkspace();
const { entries, active, activeBlank, activeId, diffMode, recentRepos, openError, opening } =
  workspace;

const graph = ref<InstanceType<typeof MetroGraph>>();
const searchBar = ref<InstanceType<typeof SearchBar>>();
const lanePopover = ref<{ lane: Lane; x: number; y: number } | null>(null);
/** The pull request whose checks are shown, and where its badge was clicked (in the window). */
const prChecks = ref<{ id: number; x: number; y: number } | null>(null);

/** A pull request badge: its checks on GitHub and Azure DevOps, its page elsewhere. */
function onPrBadge(id: number, x: number, y: number) {
  const tab = active.value;
  if (!tab) return;
  lanePopover.value = null;
  if (tab.hosted?.kind === "github" || tab.hosted?.kind === "azure") {
    prChecks.value = { id, x, y };
  } else {
    void workspace.openPullRequestPage(tab, id);
  }
}
watch(activeId, () => (prChecks.value = null));

/** Name of the highlighted lane, for the chip in the toolbar. */
const highlightName = computed(() => {
  const tab = active.value;
  if (!tab || tab.highlightLane === null) return "";
  return tab.source?.meta.lanes[tab.highlightLane]?.name ?? "this line";
});

/** The search box, floating at the top right of the graph: opened by the magnifier or Ctrl/Cmd+F. */
const searchOpen = ref(false);

async function openSearch() {
  searchOpen.value = true;
  await nextTick();
  searchBar.value?.focus();
}

function closeSearch() {
  searchOpen.value = false;
  if (active.value) workspace.clearSearch(active.value);
}

function toggleSearch() {
  if (searchOpen.value) closeSearch();
  else void openSearch();
}

// A search belongs to one repository: the box closes when another one is shown.
watch(activeId, () => (searchOpen.value = false));

async function runSearch(query: string) {
  const tab = active.value;
  if (!tab) return;
  await workspace.search(tab, query);
  jumpToMatch(workspace.active.value?.search.rows[workspace.active.value.search.current]);
}

async function changeSearchMode(mode: SearchMode, text: string) {
  const tab = active.value;
  if (!tab) return;
  await workspace.setSearchMode(tab, mode, text);
  jumpToMatch(workspace.active.value?.search.rows[workspace.active.value.search.current]);
  searchBar.value?.focus();
}

function stepMatch(delta: 1 | -1) {
  const tab = active.value;
  if (tab) jumpToMatch(workspace.stepMatch(tab, delta));
}

function jumpToMatch(row: number | null | undefined) {
  if (row !== null && row !== undefined) graph.value?.focusRow(row);
}

function highlightFromPopover() {
  const tab = active.value;
  if (tab && lanePopover.value) workspace.toggleHighlight(tab, lanePopover.value.lane.id);
  lanePopover.value = null;
}

function hideFromPopover() {
  const tab = active.value;
  const name = lanePopover.value?.lane.name;
  lanePopover.value = null;
  if (tab && name) void workspace.hideBranch(tab, name);
}

const canHideLane = computed(() => {
  const tab = active.value;
  const name = lanePopover.value?.lane.name;
  return !!tab && !!name && refsOfBranch(tab.refs, name).length > 0;
});

type MenuTarget =
  | { kind: "ref"; ref: RefInfo; commitId: string | null }
  | {
      kind: "commit";
      id: string;
      author: string;
      pullRequestTarget: string | null;
      commit: GraphRow;
    }
  | { kind: "lane"; lane: Lane }
  | { kind: "worktree"; tree: Worktree };
const menu = ref<{ target: MenuTarget; items: MenuItem[]; x: number; y: number } | null>(null);

function menuContext(canHighlight: boolean, highlighted: boolean, hidden: boolean) {
  const tab = active.value;
  const head = tab?.source?.meta.refs.find((ref) => ref.isHead);
  return {
    readOnly: tab?.readOnly ?? false,
    headId: head?.target ?? null,
    detached: !!tab && tab.headBranch === null,
    headBranch: tab?.headBranch ?? null,
    canHighlight,
    highlighted,
    hidden,
  };
}

/** Lane of a ref in the graph, if it is drawn. */
function laneOfRef(ref: RefInfo): number | null {
  const found = active.value?.source?.meta.refs.find((r) => r.fullName === ref.fullName);
  return found ? found.lane : null;
}

/** The branch a pull request of this ref is made from (a remote branch without its remote). */
const pullRequestBranchOf = (ref: RefInfo): string =>
  ref.kind === "remote" ? ref.name.slice(ref.name.indexOf("/") + 1) : ref.name;

function openRefMenu(ref: RefInfo, x: number, y: number, commitId: string | null) {
  const tab = active.value;
  if (!tab) return;
  const lane = laneOfRef(ref);
  menu.value = {
    target: { kind: "ref", ref, commitId },
    items: refMenu(ref, {
      ...menuContext(
        lane !== null,
        lane !== null && tab.highlightLane === lane,
        tab.hidden.has(ref.fullName),
      ),
      hasPullRequest: tab.pullRequests.some((pr) => pr.branch === pullRequestBranchOf(ref)),
    }),
    x,
    y,
  };
}

/** The list of what a `+N` label hides; choosing one opens the menu of that branch. */
const moreMenu = ref<{
  refs: RefInfo[];
  commitId: string | null;
  items: MenuItem[];
  x: number;
  y: number;
} | null>(null);

function onMoreRefs(target: {
  items: Array<{ label: string; ref: RefInfo }>;
  commit: GraphRow | undefined;
  clientX: number;
  clientY: number;
}) {
  moreMenu.value = {
    refs: target.items.map((item) => item.ref),
    commitId: target.commit?.id ?? null,
    items: target.items.map((item, index) => ({ id: String(index), label: item.label })),
    x: target.clientX,
    y: target.clientY,
  };
}

function onMoreSelect(id: string) {
  const current = moreMenu.value;
  moreMenu.value = null;
  const ref = current?.refs[Number(id)];
  if (current && ref) openRefMenu(ref, current.x, current.y, current.commitId);
}

watch(activeId, () => (moreMenu.value = null));

// ---------- the "more" menu of the toolbar ----------

const toolbarMenu = ref<{ items: MenuItem[]; x: number; y: number } | null>(null);
watch(activeId, () => (toolbarMenu.value = null));

function openToolbarMenu(event: MouseEvent) {
  const tab = active.value;
  if (!tab) return;
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const items: MenuItem[] = [
    {
      id: "history",
      label: workspace.historyOpen.value ? "Hide the history of positions" : "History of positions",
    },
    {
      id: "activity",
      label: workspace.activityOpen.value ? "Hide the activity log" : "Activity log",
    },
  ];
  if (tab.authors.length > 1) {
    const mark = (on: boolean) => (on ? "✓ " : "\u2003 ");
    items.push({
      id: "author:",
      label: `${mark(tab.focusAuthor === null)}All authors`,
      separatorBefore: true,
    });
    for (const author of tab.authors.slice(0, 12)) {
      const key = personKey(author.name);
      items.push({
        id: `author:${key}`,
        label: `${mark(tab.focusAuthor === key)}${author.name} (${author.count})`,
      });
    }
  }
  items.push({
    id: "readOnly",
    label: tab.readOnly ? "Allow changes" : "Switch to read-only mode",
    separatorBefore: true,
  });
  if (!platform.value.nativeMenu || !hasNativeMenu()) {
    items.push({ id: "palette", label: "Commands…" });
  }
  toolbarMenu.value = { items, x: box.right - 260, y: box.bottom + 4 };
}

function onToolbarSelect(id: string) {
  toolbarMenu.value = null;
  const tab = active.value;
  if (!tab) return;
  if (id === "history") toggleHistory();
  else if (id === "activity") toggleActivity();
  else if (id === "readOnly") workspace.setReadOnly(tab, !tab.readOnly);
  else if (id === "palette") paletteOpen.value = true;
  else if (id.startsWith("author:")) workspace.setFocusAuthor(tab, id.slice(7) || null);
}

/** The author the graph is focused on, by name (for the line under the branch). */
const focusedAuthor = computed(() => {
  const tab = active.value;
  return tab?.authors.find((author) => personKey(author.name) === tab.focusAuthor)?.name ?? null;
});

function onGraphMenu(target: GraphContextTarget) {
  const tab = active.value;
  if (!tab) return;
  const { clientX: x, clientY: y } = target;
  if (target.kind === "ref") {
    openRefMenu(target.ref, x, y, target.commit?.id ?? null);
  } else if (target.kind === "commit") {
    const pullRequestTarget = pullRequestTargetOf(target.commit.refs, tab.headBranch);
    menu.value = {
      target: {
        kind: "commit",
        id: target.commit.id,
        author: target.commit.author,
        pullRequestTarget,
        commit: target.commit,
      },
      items: commitMenu(target.commit, {
        ...menuContext(false, false, false),
        pullRequestTarget,
        selectedId: tab.selectedCommit?.id ?? null,
        hasStaged: (tab.status?.staged.length ?? 0) > 0,
        authorFocused:
          tab.focusAuthor !== null && tab.focusAuthor === personKey(target.commit.author),
      }),
      x,
      y,
    };
  } else {
    const name = target.lane.name;
    const canHide = name !== null && refsOfBranch(tab.refs, name).length > 0;
    menu.value = {
      target: { kind: "lane", lane: target.lane },
      items: laneMenu({
        ...menuContext(true, tab.highlightLane === target.lane.id, false),
        canHide,
      }),
      x,
      y,
    };
  }
}

function openWorktreeMenu(tree: Worktree, x: number, y: number) {
  const tab = active.value;
  if (!tab) return;
  menu.value = {
    target: { kind: "worktree", tree },
    items: worktreeMenu(tree, {
      readOnly: tab.readOnly,
      editorLabel: integrations.editorLabel(),
      terminalLabel: integrations.terminalLabel(),
      fileManager: platform.value.fileManager,
    }),
    x,
    y,
  };
}

function onStash(action: "apply" | "pop" | "drop", stash: StashEntry) {
  const tab = active.value;
  if (!tab) return;
  if (action === "drop") workspace.askDropStash(tab, stash);
  else void workspace.applyStash(tab, stash, action === "pop");
}

function copy(text: string) {
  void navigator.clipboard?.writeText(text).catch(() => {});
}

function onMenuSelect(id: string) {
  const tab = active.value;
  const current = menu.value;
  menu.value = null;
  if (!tab || !current) return;
  const t = current.target;
  if (t.kind === "commit") {
    const short = t.id.slice(0, 7);
    if (id === "checkoutCommit") void workspace.checkout(tab, { kind: "commit", id: t.id }, null);
    else if (id === "createBranch") workspace.askCreateBranch(tab, { id: t.id, label: short });
    else if (id === "createTag") workspace.askCreateTag(tab, { id: t.id, label: short });
    else if (id === "pullRequestHere") {
      if (tab.headBranch && t.pullRequestTarget) {
        void workspace.pullRequestAction(tab, tab.headBranch, t.pullRequestTarget);
      }
    } else if (id === "cherryPick") void workspace.cherryPick(tab, { id: t.id, label: short });
    else if (id === "revert") void workspace.revert(tab, { id: t.id, label: short });
    else if (id === "fixupInto") void workspace.fixupInto(tab, { id: t.id, label: short });
    else if (id === "reset") workspace.askReset(tab, { id: t.id, label: short });
    else if (id === "rebase") void workspace.askRebase(tab, t.id);
    else if (id === "rebaseInteractive") void workspace.askRebase(tab, t.id, true);
    else if (id === "focusAuthor") {
      workspace.setFocusAuthor(
        tab,
        tab.focusAuthor !== null && tab.focusAuthor === personKey(t.author) ? null : t.author,
      );
    } else if (id === "compareSelected") workspace.compare(tab, t.commit);
    else if (id === "compareWorktree") workspace.compareWithWorktree(tab, t.commit);
    else if (id === "copyId") copy(t.id);
  } else if (t.kind === "worktree") {
    const tree = t.tree;
    if (id === "open") void workspace.openWorktree(tree);
    else if (id === "editor")
      void workspace.openWorktreeIn(tree, "editor", integrations.editor.value);
    else if (id === "terminal") {
      void workspace.openWorktreeIn(tree, "terminal", integrations.terminal.value);
    } else if (id === "reveal") {
      void revealInFinder(tree.path).catch(() =>
        workspace.notify("error", `Could not open ${platform.value.fileManager}.`),
      );
    } else if (id === "copyPath") copy(tree.path);
    else if (id === "lock") void workspace.toggleLockWorktree(tab, tree);
    else if (id === "prune") void workspace.pruneWorktrees(tab);
    else if (id === "remove") workspace.askRemoveWorktree(tab, tree);
  } else if (t.kind === "lane") {
    if (id === "highlight") workspace.toggleHighlight(tab, t.lane.id);
    else if (id === "hide" && t.lane.name) void workspace.hideBranch(tab, t.lane.name);
  } else {
    const { ref } = t;
    if (ref.kind === "stash") {
      // The stash of the sidebar list that this label stands for.
      const stash = tab.stashes.find((entry) => entry.id === ref.target);
      if (stash && id === "stashApply") void workspace.applyStash(tab, stash, false);
      else if (stash && id === "stashPop") void workspace.applyStash(tab, stash, true);
      else if (stash && id === "stashDrop") workspace.askDropStash(tab, stash);
      return;
    }
    const target = { kind: ref.kind === "local" ? "branch" : ref.kind, name: ref.name } as const;
    if (id === "checkout") void workspace.checkout(tab, target, null);
    else if (id === "rename") workspace.askRenameBranch(tab, ref.name);
    else if (id === "upstream") workspace.askUpstream(tab, ref.name);
    else if (id === "delete") workspace.askDeleteBranch(tab, ref.name);
    else if (id === "push") void workspace.askPush(tab, ref.name);
    else if (id === "merge") void workspace.askMerge(tab, ref.name);
    else if (id === "rebase") void workspace.askRebase(tab, ref.name);
    else if (id === "reset") workspace.askReset(tab, { id: ref.target, label: ref.name });
    else if (id === "deleteRemote") {
      const slash = ref.name.indexOf("/");
      workspace.askDeleteRemoteBranch(tab, ref.name.slice(0, slash), ref.name.slice(slash + 1));
    } else if (id === "deleteTag") workspace.askDeleteTag(tab, ref.name);
    else if (id === "pushTag") void workspace.askPushTags(tab, ref.name);
    else if (id === "highlight") {
      const lane = laneOfRef(ref);
      if (lane !== null) workspace.toggleHighlight(tab, lane);
    } else if (id === "hide") workspace.toggleRef(tab, ref.fullName);
    else if (id === "compareHead") {
      const headId = tab.source?.meta.refs.find((r) => r.isHead)?.target;
      if (headId) void workspace.compareIds(tab, headId, ref.target);
    } else if (id === "copyName") copy(ref.name);
    else if (id === "openTicket") {
      const name = ref.kind === "remote" ? ref.name.slice(ref.name.indexOf("/") + 1) : ref.name;
      const ticket = ticketFromBranch(name);
      if (ticket) void workspace.openTicket(tab, ticket);
    } else if (id === "pullRequestInto") {
      // From the current branch into the branch that was clicked.
      const slash = ref.name.indexOf("/");
      const target = ref.kind === "remote" ? ref.name.slice(slash + 1) : ref.name;
      if (tab.headBranch) void workspace.pullRequestAction(tab, tab.headBranch, target);
    } else if (id === "pullRequest") {
      const slash = ref.name.indexOf("/");
      void workspace.pullRequestAction(
        tab,
        ref.kind === "remote" ? ref.name.slice(slash + 1) : ref.name,
      );
    }
  }
}

// A menu belongs to one repository.
watch(activeId, () => (menu.value = null));

// ---------- where HEAD is ----------

/** The ref HEAD points at (the checked-out branch, or the detached position). */
const headRef = computed(() => active.value?.source?.meta.refs.find((ref) => ref.isHead) ?? null);
const headRow = computed(() => headRef.value?.row ?? null);

/** The rows in view, to tell whether HEAD is above or below. */
const visibleRows = ref<[number, number] | null>(null);
watch(activeId, () => (visibleRows.value = null));
const headSide = computed(() => headSideOf(headRow.value, visibleRows.value));
const headLabel = computed(() => active.value?.headBranch ?? "detached HEAD");

/** Leaves the diff and shows a commit (clicked in the blame) in the graph. */
async function revealCommit(id: string) {
  const tab = active.value;
  if (!tab) return;
  const row = await workspace.locateCommit(tab, id);
  if (row === null) {
    tab.pendingFile = null; // a file asked to be opened with it waits for nothing
    workspace.notify("error", "That commit is not in the graph (its branch may be hidden).");
    return;
  }
  workspace.closeWorkDiff(tab);
  workspace.openFile(tab, null);
  await nextTick();
  graph.value?.focusRow(row);
}

/** "Fetch now" from the error of the automatic fetch on a tab. */
function onTabFetch(id: string) {
  const tab = entries.value.find((entry) => entry.id === id);
  if (tab && !("blank" in tab)) void workspace.fetchRemote(tab);
}

function goToHead() {
  if (headRow.value !== null) graph.value?.focusRow(headRow.value);
}

// The graph goes to HEAD when a repository is opened and whenever HEAD moves (a checkout, a
// commit, a pull, a rebase); a refresh that only adds commits elsewhere leaves the view alone.
// HEAD is selected too, unless the working tree is: a commit or an undo made from its panel keeps
// it, whenever the refresh that moves HEAD arrives.
const centeredOn = new Map<string, string>();
watch(
  () => [activeId.value, headRef.value?.target ?? null, headRow.value] as const,
  async ([id, target, row]) => {
    if (id === null || target === null || row === null) return;
    if (centeredOn.get(id) === target) return;
    centeredOn.set(id, target);
    await nextTick();
    // HEAD has its own animation when it moves: no glide nor wave here.
    graph.value?.focusRow(row, { animate: false, select: !active.value?.wip });
  },
  { flush: "post" },
);

/** Double click: the last commit of a branch (or its label) becomes the checked-out branch. */
function onActivate(target: { commit: GraphRow; ref: RefInfo | null }) {
  const tab = active.value;
  if (!tab) return;
  // A stash is not a branch: a double click on it does nothing.
  if (target.ref?.kind === "stash") return;
  // A double click on a remote branch label asks to reset the local branch that follows it.
  if (target.ref?.kind === "remote") {
    const remote = target.ref;
    const slash = remote.name.indexOf("/");
    workspace.askReset(
      tab,
      { id: target.commit.id, label: remote.name },
      remote.name.slice(slash + 1),
      false,
    );
    return;
  }
  const choice = pickCheckoutRef(target.ref ? [target.ref] : target.commit.refs);
  if (!choice) return;
  if (choice.kind === "local" && choice.isHead) {
    workspace.notify("info", `You are already on ${choice.name}.`);
    return;
  }
  void workspace.checkout(tab, {
    kind: choice.kind === "local" ? "branch" : "remote",
    name: choice.name,
  });
}

/** The working tree row pinned above the graph. */
const wipRow = computed<WipRow | null>(() => {
  const tab = active.value;
  if (!tab?.source || !tab.status) return null;
  const meta = tab.source.meta;
  const head = meta.refs.find((ref) => ref.isHead);
  const col = head ? (meta.lanes[head.lane]?.col ?? 0) : 0;
  const paths = new Set([
    ...tab.status.staged.map((e) => e.path),
    ...tab.status.unstaged.map((e) => e.path),
    ...tab.status.conflicted.map((e) => e.path),
  ]);
  const unstaged = tab.status.unstaged;
  const counts = {
    staged: tab.status.staged.length,
    modified: unstaged.filter((e) => e.state !== "untracked").length,
    untracked: unstaged.filter((e) => e.state === "untracked").length,
    conflicted: tab.status.conflicted.length,
  };
  return { col, count: paths.size, selected: tab.wip, counts };
});

/** The right panel shows the working tree when its row is selected, and also when there is no
 * history to select (a repository without commits). */
const showWorking = computed(() => {
  const tab = active.value;
  return !!tab && (tab.wip || (tab.source?.meta.total === 0 && tab.status !== null));
});

const WORK_STATUS = {
  added: "added",
  untracked: "added",
  modified: "modified",
  deleted: "deleted",
  renamed: "renamed",
  copied: "copied",
  typeChanged: "typeChanged",
} as const;

/** A changed file of the working tree in the shape the diff view takes. */
const workFile = (entry: StatusEntry): FileChange => ({
  path: entry.path,
  oldPath: entry.oldPath,
  status: WORK_STATUS[entry.state],
  additions: null,
  deletions: null,
  binary: false,
});

function toggleActivity() {
  workspace.activityOpen.value = !workspace.activityOpen.value;
  if (workspace.activityOpen.value) workspace.historyOpen.value = false;
}

function toggleHistory() {
  workspace.historyOpen.value = !workspace.historyOpen.value;
  if (workspace.historyOpen.value) workspace.activityOpen.value = false;
}

// The history is read when it is shown, and when another repository is shown.
watch(
  () => [workspace.historyOpen.value, activeId.value],
  () => {
    if (workspace.historyOpen.value && active.value) void workspace.loadReflog(active.value);
  },
);

// The activity log is read when it is shown, and when another repository is shown.
watch(
  () => [workspace.activityOpen.value, activeId.value],
  () => {
    if (workspace.activityOpen.value && active.value) void workspace.loadActivity(active.value);
  },
);

const activePrBadges = computed(() =>
  active.value ? prBadges(active.value.pullRequests, active.value.prStale) : undefined,
);

// The authors are read when a repository is shown, for the focus selector.
watch(
  activeId,
  () => {
    const tab = active.value;
    if (tab && tab.authors.length === 0) void workspace.loadAuthors(tab);
  },
  { immediate: true },
);

const settings = useSettings();
const diagnostics = useDiagnostics();
const updates = useUpdates();
const { ticketPrefill, autoFetchMinutes, updateCheck, diffInTerminal } = useGeneralSettings();

/** The open diff in the external diff tool (in the terminal chosen, if the setting says so). */
function openExternalDiff() {
  if (active.value) {
    void workspace.openDifftool(
      active.value,
      diffInTerminal.value ? integrations.terminal.value : null,
    );
  }
}

// ---------- the fetch made in the background ----------

let notificationAsked = false;
async function autoFetchTick() {
  // Only while the window is shown; a repository busy with something else waits.
  if (document.visibilityState !== "visible") return;
  for (const tab of workspace.autoFetchDue(autoFetchMinutes.value)) {
    const result = await workspace.autoFetch(tab);
    const news = result ? describeUpdates(tab.name, result.updates) : null;
    if (news) {
      // The fetch is on by default: the system is asked once, the first time there is news.
      if (!notificationAsked) {
        notificationAsked = true;
        await ensureNotificationPermission();
      }
      void sendDesktopNotification(news.title, news.body);
    }
    // The branch checked out moved on its remote: offer to bring the commits in.
    const head = result ? headUpdate(tab.headBranch, result.updates) : null;
    if (head && !tab.readOnly) {
      const count = `${head.newCommits} new commit${head.newCommits === 1 ? "" : "s"}`;
      workspace.notify("info", `${tab.name}: ${count} on ${head.upstream}.`, {
        label: "Pull",
        run: () => workspace.pull(tab),
      });
    }
  }
}
let autoFetchTimer: ReturnType<typeof setInterval> | undefined;
let updateCheckTimer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
  autoFetchTimer = setInterval(() => void autoFetchTick(), 30_000);
  // Once a day, a few seconds after the start so that the repositories open first.
  updateCheckTimer = setTimeout(() => void updates.checkIfDue(updateCheck.value), 5_000);
});
onBeforeUnmount(() => {
  clearInterval(autoFetchTimer);
  clearTimeout(updateCheckTimer);
});
// Switching the option on fetches at once, not after the next beat.
watch(autoFetchMinutes, (minutes, before) => {
  if (minutes > 0 && before === 0) void autoFetchTick();
});

// The ticket of the branch starts an empty commit box; the hosting service says how to write it.
watch(
  ticketPrefill,
  (on) => {
    workspace.ticketPrefill.value = on;
    if (active.value) workspace.prefillTicket(active.value);
  },
  { immediate: true },
);
watch(
  () => [activeId.value, active.value?.headBranch, active.value?.hosted] as const,
  async () => {
    const tab = active.value;
    if (!tab) return;
    if (!tab.hosted) await workspace.loadHosted(tab);
    workspace.prefillTicket(tab);
    void workspace.loadPullRequests(tab);
  },
  { immediate: true },
);
const graphSettings = useGraphSettings();
const density = graphSettings.density;

// ---------- the menu bar (macOS) ----------

const integrations = useIntegrations();
const { info: platform } = usePlatform();
const { fileMenu, closeFileMenu } = useFileMenu();

const fileMenuItems = computed<MenuItem[]>(() => {
  const target = fileMenu.value;
  const readOnly = active.value?.readOnly ?? false;
  const ignore: MenuItem[] = target?.untracked
    ? ignoreChoices(target.path).map((choice, index) => ({
        id: `ignore:${choice.pattern}`,
        label: `${choice.label} (${choice.pattern})`,
        separatorBefore: index === 0,
        disabled: readOnly ? "Read-only mode is on." : undefined,
      }))
    : [];
  return [
    { id: "fileHistory", label: "Show the history of this file" },
    { id: "openEditor", label: `Open in ${integrations.editorLabel()}`, separatorBefore: true },
    { id: "openTerminal", label: `Open ${integrations.terminalLabel()} in the repository` },
    ...ignore,
    { id: "copyPath", label: "Copy the path", separatorBefore: true },
  ];
});

function onFileMenuSelect(id: string) {
  const tab = active.value;
  const target = fileMenu.value;
  closeFileMenu();
  if (!tab || !target) return;
  if (id === "openEditor") void workspace.openInEditor(tab, integrations.editor.value, target.path);
  else if (id === "openTerminal") void workspace.openInTerminal(tab, integrations.terminal.value);
  else if (id === "copyPath") copy(target.path);
  else if (id === "fileHistory") {
    workspace.historyOpen.value = false;
    workspace.activityOpen.value = false;
    void workspace.openFileHistory(tab, target.path);
  } else if (id.startsWith("ignore:"))
    void workspace.addToGitignore(tab, id.slice("ignore:".length));
}

// A menu belongs to one repository.
watch(activeId, closeFileMenu);

const menuState = computed<AppMenuState>(() => {
  const tab = active.value;
  return {
    hasRepo: !!tab,
    canWrite: !!tab && !tab.readOnly && !tab.busy,
    remoteBusy: !!tab && tab.remote !== null,
    readOnly: tab?.readOnly ?? false,
    detached: !!tab && tab.headBranch === null,
    hasHead: headRow.value !== null,
    tabCount: entries.value.length,
    recents: recentRepos.value.map((r) => ({ path: r.path, name: r.name })),
    branches: (tab?.refs ?? [])
      .filter((ref) => ref.kind === "local")
      .map((ref) => ({ name: ref.name, isHead: ref.isHead })),
    density: density.value,
    activityOpen: workspace.activityOpen.value,
    historyOpen: workspace.historyOpen.value,
    editorLabel: integrations.editorLabel(),
    terminalLabel: integrations.terminalLabel(),
    fileManager: platform.value.fileManager,
    os: platform.value.os,
  };
});

function shiftTab(delta: 1 | -1) {
  const list = entries.value;
  if (list.length < 2) return;
  const index = list.findIndex((tab) => tab.id === activeId.value);
  workspace.activate(list[(index + delta + list.length) % list.length].id);
}

/** What a choice in the menu bar does: the same things the toolbar and the sidebar do. */
function onMenuAction(id: string) {
  const { name, arg } = parseMenuAction(id);
  const tab = active.value;
  switch (name) {
    case "settings":
      settings.openSettings();
      return;
    case "palette":
      paletteOpen.value = true;
      return;
    case "diagnostics":
      diagnostics.openDiagnostics();
      return;
    case "quit":
      void getCurrentWindow().close();
      return;
    case "checkUpdates":
      void updates.checkNow();
      return;
    case "open":
      void workspace.pickAndOpen();
      return;
    case "recent":
      void workspace.openPath(arg);
      return;
    case "clearRecents":
      workspace.clearRecents();
      return;
    case "nextTab":
      shiftTab(1);
      return;
    case "previousTab":
      shiftTab(-1);
      return;
  }
  if (!tab) return;
  switch (name) {
    case "closeTab":
      void workspace.closeTab(tab.id);
      break;
    case "fetch":
      void workspace.fetchRemote(tab);
      break;
    case "pull":
      void workspace.pull(tab);
      break;
    case "push":
      void workspace.push(tab);
      break;
    case "pushTags":
      void workspace.askPushTags(tab, null);
      break;
    case "remotes":
      void workspace.askRemotes(tab);
      break;
    case "refresh":
      void workspace.refreshGraph(tab);
      void workspace.loadPullRequests(tab, true);
      break;
    case "readOnly":
      void workspace.setReadOnly(tab, !tab.readOnly);
      break;
    case "openEditor":
      void workspace.openInEditor(tab, integrations.editor.value, null);
      break;
    case "openTerminal":
      void workspace.openInTerminal(tab, integrations.terminal.value);
      break;
    case "pullRequest":
      if (tab.headBranch) void workspace.pullRequestAction(tab, tab.headBranch);
      break;
    case "reveal":
      void revealInFinder(tab.path).catch(() =>
        workspace.notify("error", `Could not open ${platform.value.fileManager}.`),
      );
      break;
    case "copyPath":
      copy(tab.path);
      break;
    case "newBranch":
      workspace.askCreateBranch(tab, null);
      break;
    case "checkout":
      void workspace.checkout(tab, { kind: "branch", name: arg });
      break;
    case "merge":
      void workspace.askMerge(tab, arg);
      break;
    case "rebase":
      void workspace.askRebase(tab, arg);
      break;
    case "stash":
      workspace.askStash(tab);
      break;
    case "search":
      void openSearch();
      break;
    case "goToHead":
      goToHead();
      break;
    case "density":
      graphSettings.setDensity(arg === "detailed" ? "detailed" : "compact");
      break;
    case "activity":
      toggleActivity();
      break;
    case "toggleRemotes":
      void workspace.toggleKind(tab, "remote");
      break;
    case "history":
      toggleHistory();
      break;
    case "undoLast":
      void workspace.undoLast(tab);
      break;
  }
}

// The command palette lists what the menu bar offers (and can run it), on every system.
const paletteOpen = ref(false);
const recentActions = ref<string[]>([]);
const paletteItems = computed(() =>
  paletteOpen.value ? paletteEntries(buildMenuModel(menuState.value)) : [],
);

function runFromPalette(id: string) {
  paletteOpen.value = false;
  recentActions.value = remember(recentActions.value, id);
  onMenuAction(id);
}

if (hasNativeMenu()) {
  watch(
    menuState,
    (state) => void setNativeMenu(buildMenuModel(state), onMenuAction).catch(() => {}),
    { immediate: true, deep: true },
  );
}

// Ctrl/Cmd+F goes to the search box.
function onKeydown(event: KeyboardEvent) {
  // Cmd+, (Ctrl+, elsewhere) opens the settings, as in most desktop apps.
  if ((event.ctrlKey || event.metaKey) && event.key === ",") {
    event.preventDefault();
    settings.openSettings();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "k") {
    event.preventDefault();
    paletteOpen.value = true;
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f" && active.value) {
    event.preventDefault();
    openSearch();
  }
}
onMounted(() => document.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => document.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div class="bg-background text-foreground flex h-screen flex-col">
    <DiagnosticsDialog />
    <UpdateDialog />
    <CommandPalette
      v-if="paletteOpen"
      :entries="paletteItems"
      :recent="recentActions"
      @run="runFromPalette"
      @close="paletteOpen = false"
    />
    <TabBar
      :entries="entries"
      :active-id="activeId"
      @activate="workspace.activate"
      @close="workspace.closeTab"
      @new="workspace.newTab"
      @reorder="workspace.reorderTab"
      @fetch="onTabFetch"
    />

    <div v-if="active" class="relative flex min-h-0 flex-1">
      <div class="flex w-64 shrink-0 flex-col border-r">
        <div class="min-h-0 flex-1">
          <RepoSidebar
            :tab="active"
            @toggle-ref="workspace.toggleRef(active, $event)"
            @toggle-refs="workspace.toggleRefs(active, $event)"
            @toggle-kind="workspace.toggleKind(active, $event)"
            @toggle-highlight="workspace.toggleHighlight(active, $event)"
            @jump="graph?.focusRow($event)"
            @ref-menu="(ref, x, y) => openRefMenu(ref, x, y, null)"
            @open-pr="onPrBadge"
            @open-worktree="workspace.openWorktree($event)"
            @create-worktree="workspace.askCreateWorktree(active)"
            @manage-remotes="workspace.askRemotes(active)"
            @push-tags="workspace.askPushTags(active, null)"
            @worktree-menu="openWorktreeMenu"
            @stash="onStash"
          />
        </div>
        <div class="border-t p-1.5">
          <SettingsButton />
        </div>
      </div>

      <main class="flex min-w-0 flex-1 flex-col">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-1.5 text-xs">
          <div class="min-w-48 flex-1">
            <div class="truncate text-[13px]" :title="active.path">
              <span class="text-muted-foreground">{{ active.path }}</span>
              <template v-if="active.headBranch">
                · <strong class="font-semibold">{{ active.headBranch }}</strong>
              </template>
            </div>
            <div class="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span v-if="active.status" class="inline-flex max-w-full min-w-0 items-center gap-2">
                <span class="inline-flex min-w-0 items-center gap-1.5">
                  <span
                    class="size-2 shrink-0 rounded-full"
                    :class="active.status.behind ? 'bg-status-modified' : 'bg-status-added'"
                  />
                  <span class="truncate" :title="active.status.upstream ?? undefined">
                    {{ active.status.upstream ?? "no upstream" }}
                  </span>
                </span>
                <span
                  v-if="active.status.upstream"
                  class="bg-muted shrink-0 rounded-full border px-2 font-medium tabular-nums"
                  :class="{
                    'border-status-modified/40 text-status-modified': active.status.behind,
                  }"
                  title="Commits to send, commits to bring in"
                >
                  ↑{{ active.status.ahead }} ↓{{ active.status.behind }}
                </span>
              </span>
              <span v-if="active.loading">Updating the graph…</span>
              <span
                v-if="active.readOnly"
                class="inline-flex items-center gap-1 rounded-full border border-status-modified/40 bg-status-modified/10 px-2 text-status-modified"
                title="Read-only mode is on: nothing can be changed."
              >
                <Lock class="size-3" /> read-only
              </span>
              <button
                v-if="focusedAuthor"
                class="bg-accent hover:bg-accent/70 inline-flex items-center gap-1 rounded-full px-2 whitespace-nowrap"
                title="Remove the author focus"
                @click="workspace.setFocusAuthor(active, null)"
              >
                Focus: {{ focusedAuthor }} <X class="size-3" />
              </button>
              <button
                v-if="active.highlightLane !== null"
                class="bg-accent hover:bg-accent/70 inline-flex items-center gap-1 rounded-full px-2 whitespace-nowrap"
                title="Remove the highlight"
                @click="workspace.clearHighlight(active)"
              >
                Highlighting {{ highlightName }} <X class="size-3" />
              </button>
            </div>
          </div>
          <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
            <div
              class="divide-border inline-flex divide-x overflow-hidden rounded-lg border"
              role="group"
              aria-label="Remotes"
            >
              <Button
                variant="ghost"
                class="rounded-none"
                title="Download new commits from the remotes"
                :disabled="active.remote !== null"
                @click="workspace.fetchRemote(active)"
              >
                <RefreshCw class="size-3.5" />
                Fetch
              </Button>
              <Button
                :variant="active.status?.behind && !active.status.ahead ? 'default' : 'ghost'"
                class="rounded-none"
                :title="
                  active.readOnly
                    ? 'Read-only mode is on.'
                    : 'Fetch and bring the upstream commits into this branch'
                "
                :disabled="active.remote !== null || active.busy || active.readOnly"
                @click="workspace.pull(active)"
              >
                <ArrowDown class="size-3.5" />
                Pull
                <span
                  v-if="active.status?.behind"
                  :class="
                    active.status.ahead
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-primary-foreground text-primary'
                  "
                  class="rounded px-1 text-[10px] leading-4"
                  :title="`${active.status.behind} commit(s) to bring in`"
                >
                  {{ active.status.behind }}
                </span>
              </Button>
              <Button
                :variant="active.status?.ahead && !active.status.behind ? 'default' : 'ghost'"
                class="rounded-none"
                :title="
                  active.readOnly ? 'Read-only mode is on.' : 'Send this branch to its upstream'
                "
                :disabled="active.remote !== null || active.busy || active.readOnly"
                @click="workspace.push(active)"
              >
                <ArrowUp class="size-3.5" />
                Push
                <span
                  v-if="active.status?.ahead"
                  :class="
                    active.status.behind
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-primary-foreground text-primary'
                  "
                  class="rounded px-1 text-[10px] leading-4"
                  :title="`${active.status.ahead} commit(s) to send`"
                >
                  {{ active.status.ahead }}
                </span>
              </Button>
            </div>
            <div class="flex gap-1" role="group" aria-label="Tools">
              <Button
                size="icon"
                :variant="searchOpen ? 'default' : 'ghost'"
                title="Search the commits (Cmd/Ctrl+F)"
                aria-label="Search the commits"
                :aria-pressed="searchOpen"
                @click="toggleSearch"
              >
                <Search class="size-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                :disabled="headRow === null"
                :title="`Scroll the graph to where you are (${headLabel})`"
                aria-label="Go to HEAD"
                @click="goToHead"
              >
                <Crosshair class="size-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                :title="active.readOnly ? 'Read-only mode is on.' : 'Put the changes aside'"
                aria-label="Stash"
                :disabled="active.busy || active.readOnly"
                @click="workspace.askStash(active)"
              >
                <Archive class="size-4" />
              </Button>
              <Button
                size="icon"
                :variant="toolbarMenu ? 'secondary' : 'ghost'"
                title="History, activity, author focus, read-only mode"
                aria-label="More"
                aria-haspopup="menu"
                :aria-expanded="toolbarMenu !== null"
                @click="toolbarMenu ? (toolbarMenu = null) : openToolbarMenu($event)"
              >
                <Ellipsis class="size-4" />
              </Button>
            </div>
          </div>
        </div>

        <div
          v-if="active.error"
          class="flex items-center gap-2 border-b px-3 py-2 text-sm"
          role="alert"
        >
          <span class="text-destructive min-w-0 flex-1 break-words">{{ active.error }}</span>
          <Button size="sm" variant="outline" @click="workspace.retry(active)">Retry</Button>
          <Button size="sm" variant="ghost" @click="active.error = ''">Dismiss</Button>
        </div>

        <OperationBanner :tab="active" />

        <div class="relative min-h-0 flex-1">
          <SearchBar
            v-if="searchOpen"
            :key="active.id"
            ref="searchBar"
            class="absolute top-2 right-6 z-30 shadow-popover"
            :query="active.search.query"
            :mode="active.searchMode"
            :total="active.search.total"
            :current="active.search.current"
            :loading="active.search.loading"
            :error="active.search.error"
            @search="runSearch"
            @step="stepMatch"
            @clear="workspace.clearSearch(active)"
            @update:mode="changeSearchMode"
            @close="closeSearch"
          />
          <MetroGraph
            v-if="active.source && active.source.meta.total > 0"
            :key="active.id"
            ref="graph"
            :density="density"
            :zoom="graphSettings.zoom.value"
            :selected="active.selected"
            :initial-scroll-top="active.scrollTop"
            :anchor="active.anchor"
            :meta="active.source.meta"
            :fetch-page="active.source.fetchPage"
            :highlight-lane="active.highlightLane"
            :matches="active.search.rows"
            :wip="wipRow"
            :head-row="headRow"
            :initials="graphSettings.showInitials.value"
            :pr-badges="activePrBadges"
            :focus-author="active.focusAuthor"
            :compare-row="active.compareBase?.row ?? null"
            :busy="active.remote !== null && ['fetch', 'pull', 'push'].includes(active.remote.kind)"
            :alert="!!active.status?.operation || (active.status?.conflicted.length ?? 0) > 0"
            :merged-commit="active.lastMerge"
            @pr-click="onPrBadge($event.id, $event.x, $event.y)"
            @update:density="graphSettings.setDensity"
            @update:zoom="graphSettings.setZoom"
            @wip-click="workspace.selectWip(active)"
            @lane-click="lanePopover = $event"
            @context-menu="onGraphMenu"
            @more-refs="onMoreRefs"
            @activate="onActivate"
            @range="(first, last) => (visibleRows = [first, last])"
            @update:selected="workspace.select(active, $event)"
            @update:scroll-top="active.scrollTop = $event"
            @update:top-commit="active.topAnchor = $event"
            @select="workspace.select(active, $event.row, $event)"
            @compare="workspace.compare(active, $event)"
            @error="active.error = $event"
          />
          <button
            v-if="headSide"
            class="bg-primary text-primary-foreground absolute right-5 z-10 rounded-full px-3 py-1 text-xs shadow-popover"
            :class="headSide === 'above' ? 'top-[4.25rem]' : 'bottom-10'"
            :title="`You are on ${headLabel}: click to go there`"
            @click="goToHead"
          >
            {{ headSide === "above" ? "↑" : "↓" }} HEAD · {{ headLabel }}
          </button>
          <LanePopover
            v-if="lanePopover && active.source"
            :lane="lanePopover.lane"
            :x="lanePopover.x"
            :y="lanePopover.y"
            :highlighted="active.highlightLane === lanePopover.lane.id"
            :can-hide="canHideLane"
            @highlight="highlightFromPopover"
            @hide="hideFromPopover"
            @close="lanePopover = null"
          />
          <div
            v-else-if="!active.source || active.source.meta.total === 0"
            class="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm"
          >
            <template v-if="active.loading">Reading the history…</template>
            <template v-else-if="active.source && active.hidden.size > 0">
              <p>Every branch and tag is hidden, so there is nothing to draw.</p>
              <Button size="sm" @click="workspace.showAllRefs(active)">Show all refs</Button>
            </template>
            <template v-else-if="active.source">
              <p>This repository has no commits yet.</p>
            </template>
            <template v-else>
              <p>The graph is not available.</p>
              <Button size="sm" variant="outline" @click="workspace.retry(active)"
                >Try again</Button
              >
            </template>
          </div>
          <DiffView
            v-if="active.workDiff"
            :key="`work:${active.workDiff.area}:${active.workDiff.entry.path}`"
            v-model:mode="diffMode"
            class="absolute inset-0 z-20"
            :file="workFile(active.workDiff.entry)"
            :commit-id="`work:${active.workDiff.area}`"
            :version="active.workDiffVersion"
            :heading="active.workDiff.area === 'staged' ? 'Staged changes' : 'Unstaged changes'"
            :load="(force) => workspace.workingDiff(active!, force)"
            :hunk-action="{
              label: active.workDiff.area === 'unstaged' ? 'Stage hunk' : 'Unstage hunk',
              disabled: active.busy || active.readOnly,
              run: (id) =>
                active!.workDiff?.area === 'unstaged'
                  ? workspace.stageHunk(active!, active!.workDiff.entry.path, id)
                  : workspace.unstageHunk(active!, active!.workDiff!.entry.path, id),
            }"
            :line-action="{
              label: active.workDiff.area === 'unstaged' ? 'Stage lines' : 'Unstage lines',
              disabled: active.busy || active.readOnly,
              run: (id, lines) =>
                active!.workDiff?.area === 'unstaged'
                  ? workspace.stageLines(active!, active!.workDiff.entry.path, id, lines)
                  : workspace.unstageLines(active!, active!.workDiff!.entry.path, id, lines),
            }"
            :blame="{ load: () => workspace.blame(active!, null, active!.workDiff!.entry.path) }"
            :external="active.workDiff.entry.state === 'untracked' ? null : openExternalDiff"
            @open-commit="revealCommit"
            @close="workspace.closeWorkDiff(active)"
          />
          <DiffView
            v-else-if="active.openFile && active.selectedCommit"
            :key="`${active.selectedCommit.id}:${active.openFile.path}`"
            v-model:mode="diffMode"
            :version="active.compareWorktree ? active.compareVersion : undefined"
            class="absolute inset-0 z-20"
            :file="active.openFile"
            :commit-id="active.selectedCommit.id"
            :load="(force) => workspace.fileDiff(active!, force)"
            :blame="{
              load: () =>
                workspace.blame(active!, active!.selectedCommit!.id, active!.openFile!.path),
            }"
            :external="openExternalDiff"
            @open-commit="revealCommit"
            @close="workspace.openFile(active, null)"
          />
          <ConflictResolver
            v-if="active.resolverPath !== null"
            :key="`resolve:${active.id}`"
            :tab="active"
            class="absolute inset-0 z-30"
          />
        </div>
      </main>

      <div class="w-80 shrink-0 overflow-hidden border-l">
        <WorkingPanel v-if="showWorking" :tab="active" />
        <CommitPanel
          v-else
          :commit="active.selectedCommit"
          :base="active.compareBase"
          :worktree="active.compareWorktree"
          :detail="active.detail"
          :loading="active.detailLoading"
          :error="active.detailError"
          :open-path="active.openFile?.path ?? null"
          :hosted="active.hosted"
          @open-file="workspace.openFile(active, $event)"
          @end-compare="workspace.endCompare(active)"
          @open-ticket="workspace.openTicket(active, $event)"
        />
      </div>

      <ActivityPanel
        v-if="workspace.activityOpen.value"
        :tab="active"
        @close="workspace.activityOpen.value = false"
      />
      <FileHistoryPanel
        :tab="active"
        @close="workspace.closeFileHistory(active)"
        @open-commit="revealCommit"
      />
      <HistoryPanel
        v-if="workspace.historyOpen.value"
        :tab="active"
        @close="workspace.historyOpen.value = false"
      />
      <IdentityDialog :tab="active" />
      <BranchDialogs :tab="active" />
      <RemoteDialogs :tab="active" />
      <RemotesDialog :tab="active" />
      <PullRequestDialog :tab="active" />
      <WorktreeDialogs :tab="active" />
      <HistoryDialogs :tab="active" />
      <MergeDialogs :tab="active" />
      <RebaseDialog :tab="active" />
      <RemoteStatus :tab="active" />
      <ContextMenu
        v-if="moreMenu"
        :items="moreMenu.items"
        :x="moreMenu.x"
        :y="moreMenu.y"
        @select="onMoreSelect"
        @close="moreMenu = null"
      />
      <ContextMenu
        v-if="toolbarMenu"
        :items="toolbarMenu.items"
        :x="toolbarMenu.x"
        :y="toolbarMenu.y"
        @select="onToolbarSelect"
        @close="toolbarMenu = null"
      />
      <ContextMenu
        v-if="fileMenu"
        :items="fileMenuItems"
        :x="fileMenu.x"
        :y="fileMenu.y"
        @select="onFileMenuSelect"
        @close="closeFileMenu"
      />
      <ContextMenu
        v-if="menu"
        :items="menu.items"
        :x="menu.x"
        :y="menu.y"
        @select="onMenuSelect"
        @close="menu = null"
      />
    </div>

    <div v-else class="relative flex min-h-0 flex-1 flex-col">
      <WelcomeScreen
        :key="activeBlank?.id ?? 'welcome'"
        class="min-h-0 flex-1"
        :recents="recentRepos"
        :error="openError"
        :busy="opening"
        :blank="activeBlank"
        @open="workspace.pickAndOpen"
        @open-recent="workspace.openPath"
        @forget="workspace.forgetRecent"
      />
      <RemoteStatus v-if="activeBlank" :tab="activeBlank" />
    </div>

    <p v-if="active && openError" class="text-destructive border-t px-3 py-1 text-xs" role="alert">
      {{ openError }}
    </p>
    <div v-if="!active" class="border-t p-1.5">
      <SettingsButton />
    </div>
    <PrChecksPopover
      v-if="prChecks && active"
      :id="prChecks.id"
      :pr="active.pullRequests.find((pr) => pr.id === prChecks!.id)"
      :x="prChecks.x"
      :y="prChecks.y"
      :load="() => workspace.pullRequestDetails(active!, prChecks!.id)"
      @open="workspace.openPullRequestPage(active, prChecks.id)"
      @close="prChecks = null"
    />
    <SettingsDialog />
    <NoticeHost />
    <TruncationTip />
  </div>
</template>
