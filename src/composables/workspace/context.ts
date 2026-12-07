import { computed, type ComputedRef, ref, type Ref, shallowRef, type ShallowRef } from "vue";
import type { RepoBackend } from "@/lib/backend";
import type { Density } from "@/lib/metro/metrics";
import type { ReadOnlyStore } from "@/lib/readOnly";
import type { RecentRepo, RecentStore } from "@/lib/recents";
import type { SessionStore } from "@/lib/session";
import type { WorkspaceInternals } from "./index";
import type { BlankTab, DiffMode, Notice, RepoTab, TabEntry } from "./types";

/**
 * What every part of the workspace shares: the backend and the stores, the state of the tabs,
 * and `ws`, every function of every part, filled in once all of them are made. A part calls
 * another one through `ws` (`ws.refreshGraph(tab)`), only when it runs, never while it is made.
 */
export interface WorkspaceContext {
  backend: RepoBackend;
  recents: RecentStore;
  readOnlyStore: ReadOnlyStore;
  sessionStore: SessionStore;
  /** The tabs of a repository, in the order they are shown. */
  tabs: ShallowRef<RepoTab[]>;
  blanks: ShallowRef<BlankTab[]>;
  /** The ids of every tab, repositories and blank ones, in the order they are shown. */
  order: ShallowRef<string[]>;
  activeId: Ref<string | null>;
  density: Ref<Density>;
  diffMode: Ref<DiffMode>;
  recentRepos: Ref<RecentRepo[]>;
  /** Last error of an open attempt that did not produce a tab. */
  openError: Ref<string>;
  opening: Ref<boolean>;
  active: ComputedRef<RepoTab | null>;
  activeBlank: ComputedRef<BlankTab | null>;
  /** Every tab, in the order of the tab bar. */
  entries: ComputedRef<TabEntry[]>;
  notices: Ref<Notice[]>;
  activityOpen: Ref<boolean>;
  historyOpen: Ref<boolean>;
  /** Whether an empty commit box starts with the ticket of the branch. */
  ticketPrefill: Ref<boolean>;
  /** A new id for a fetch, pull, push or clone. */
  nextOpId: () => string;
  ws: WorkspaceInternals;
}

export function createContext(
  backend: RepoBackend,
  recents: RecentStore,
  readOnlyStore: ReadOnlyStore,
  sessionStore: SessionStore,
): WorkspaceContext {
  const tabs = shallowRef<RepoTab[]>([]);
  const blanks = shallowRef<BlankTab[]>([]);
  const order = shallowRef<string[]>([]);
  const activeId = ref<string | null>(null);
  let opCount = 0;
  return {
    backend,
    recents,
    readOnlyStore,
    sessionStore,
    tabs,
    blanks,
    order,
    activeId,
    density: ref<Density>("compact"),
    diffMode: ref<DiffMode>("unified"),
    recentRepos: ref<RecentRepo[]>(recents.list()),
    openError: ref(""),
    opening: ref(false),
    active: computed(() => tabs.value.find((tab) => tab.id === activeId.value) ?? null),
    activeBlank: computed(() => blanks.value.find((tab) => tab.id === activeId.value) ?? null),
    entries: computed<TabEntry[]>(() =>
      order.value.flatMap((id) => {
        const entry =
          tabs.value.find((tab) => tab.id === id) ?? blanks.value.find((b) => b.id === id);
        return entry ? [entry] : [];
      }),
    ),
    notices: ref<Notice[]>([]),
    activityOpen: ref(false),
    historyOpen: ref(false),
    ticketPrefill: ref(true),
    nextOpId: () => `op-${Date.now().toString(36)}-${++opCount}`,
    // Filled in by `createWorkspace` once every part is made.
    ws: {} as WorkspaceInternals,
  };
}
