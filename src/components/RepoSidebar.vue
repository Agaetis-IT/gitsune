<script setup lang="ts">
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Cloud,
  Ellipsis,
  Eye,
  EyeOff,
  Focus,
  Folder,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Lock,
  Plus,
  Search,
  Tag,
} from "@lucide/vue";
import { computed, ref } from "vue";
import ContextMenu from "@/components/ContextMenu.vue";
import { Input } from "@/components/ui/input";
import type { RepoTab } from "@/composables/useWorkspace";
import { type RefInfo, type RefKind, STASH_REF, type StashEntry, type Worktree } from "@/lib/api";
import type { MenuItem } from "@/lib/menus";
import { prBadges } from "@/lib/prStatus";
import { buildRows, filterRefs, folderPaths, splitMatch } from "@/lib/refTree";
import { checkedOutElsewhere, folderName, samePath } from "@/lib/worktrees";
import { ICON_PATHS } from "@/lib/metro/iconPaths";

const props = defineProps<{ tab: RepoTab }>();
const emit = defineEmits<{
  toggleRef: [fullName: string];
  /** Hide the refs of a folder, or show them again when all of them are hidden. */
  toggleRefs: [fullNames: string[]];
  toggleKind: [kind: RefKind];
  toggleHighlight: [lane: number];
  /** Right click on a ref (window coordinates). */
  refMenu: [ref: RefInfo, x: number, y: number];
  jump: [row: number];
  /** The pull request badge of a branch was clicked. */
  openPr: [id: number, x: number, y: number];
  openWorktree: [tree: Worktree];
  createWorktree: [];
  /** The button of the remotes group: add, rename or remove a remote. */
  manageRemotes: [];
  /** The button of the tags group: push the tags to a remote. */
  pushTags: [];
  /** Right click on a working tree (window coordinates). */
  worktreeMenu: [tree: Worktree, x: number, y: number];
  stash: [action: "apply" | "pop" | "drop", stash: StashEntry];
}>();

const stashesCollapsed = ref(false);
/** The stashes are left out of the graph when this name is among the hidden ones. */
const stashesHidden = computed(() => props.tab.hidden.has(STASH_REF));
const worktreesCollapsed = ref(false);

/** The other working tree that has this local branch checked out, if any. */
function elsewhereOf(ref: RefInfo): Worktree | undefined {
  return ref.kind === "local"
    ? checkedOutElsewhere(props.tab.worktrees, props.tab.path, ref.name)
    : undefined;
}

const badges = computed(() => prBadges(props.tab.pullRequests, props.tab.prStale));
/** The pull request badge of a branch row (local or remote); tags have none. */
function badgeOf(ref: RefInfo) {
  if (ref.kind === "tag") return undefined;
  const name = ref.kind === "remote" ? ref.name.slice(ref.name.indexOf("/") + 1) : ref.name;
  return badges.value.get(name);
}

/** The kinds the lists of the sidebar show (a stash has its own section). */
type ListedKind = Exclude<RefKind, "stash">;

const GROUPS: Array<{ kind: ListedKind; title: string; icon: typeof GitBranch }> = [
  { kind: "local", title: "Local branches", icon: GitBranch },
  { kind: "remote", title: "Remotes", icon: Cloud },
  { kind: "tag", title: "Tags", icon: Tag },
];

const collapsed = ref<Record<ListedKind, boolean>>({ local: false, remote: false, tag: true });

/** Lane of each visible ref, to highlight its branch. */
const laneOf = computed(
  () => new Map((props.tab.source?.meta.refs ?? []).map((ref) => [ref.fullName, ref.lane])),
);

/** Row of each visible ref, to jump to its commit. */
const rowOf = computed(
  () => new Map((props.tab.source?.meta.refs ?? []).map((ref) => [ref.fullName, ref.row])),
);

// ---------- folders ----------

const FOLDERS_KEY = "gitsune:sidebar-folders";

function readClosed(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(FOLDERS_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((k) => typeof k === "string") : []);
  } catch {
    return new Set();
  }
}

/** The folders the user closed, per repository (`path|kind|folder`), kept between sessions. */
const closed = ref<Set<string>>(readClosed());

const folderKey = (kind: RefKind, path: string) => `${props.tab.path}|${kind}|${path}`;

function toggleFolder(kind: RefKind, path: string) {
  const next = new Set(closed.value);
  const key = folderKey(kind, path);
  if (!next.delete(key)) next.add(key);
  closed.value = next;
  try {
    localStorage.setItem(FOLDERS_KEY, JSON.stringify([...next]));
  } catch {
    // Not kept: the folders open again next time.
  }
}

function setAllFolders(kind: RefKind, refs: RefInfo[], close: boolean) {
  const next = new Set(closed.value);
  for (const path of folderPaths(refs)) {
    if (close) next.add(folderKey(kind, path));
    else next.delete(folderKey(kind, path));
  }
  closed.value = next;
  try {
    localStorage.setItem(FOLDERS_KEY, JSON.stringify([...next]));
  } catch {
    // Not kept.
  }
}

const query = ref("");
const filtering = computed(() => query.value.trim() !== "");

const groups = computed(() =>
  GROUPS.map((group) => {
    const all = props.tab.refs.filter((ref) => ref.kind === group.kind);
    // A filter shows what matches with every folder open.
    const refs = filterRefs(all, query.value);
    const hidden = refs.filter((ref) => props.tab.hidden.has(ref.fullName)).length;
    const closedHere = filtering.value
      ? new Set<string>()
      : new Set(folderPaths(all).filter((path) => closed.value.has(folderKey(group.kind, path))));
    return {
      ...group,
      all,
      refs,
      hidden,
      rows: buildRows(refs, closedHere),
      folders: closedHere.size,
    };
  }).filter((group) => !filtering.value || group.refs.length > 0),
);

const isCollapsed = (kind: ListedKind) => !filtering.value && collapsed.value[kind];

/** The branch HEAD is on, pinned above the lists with where it stands. */
const current = computed(() => {
  const status = props.tab.status;
  if (!status || (!status.branch && !status.detached)) return null;
  const head = props.tab.refs.find((ref) => ref.isHead);
  return {
    name: status.branch ?? `detached at ${status.head?.slice(0, 7) ?? "?"}`,
    upstream: status.upstream,
    ahead: status.ahead,
    behind: status.behind,
    changes: status.staged.length + status.unstaged.length,
    conflicts: status.conflicted.length,
    row: head ? rowOf.value.get(head.fullName) : undefined,
  };
});

/** Splits a label to highlight what the filter matched. */
const parts = (label: string) => splitMatch(label, query.value);

// ---------- the menu of a group ----------

const groupMenu = ref<{ kind: ListedKind; items: MenuItem[]; x: number; y: number } | null>(null);

function openGroupMenu(group: (typeof groups.value)[number], event: MouseEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const items: MenuItem[] = [];
  if (group.rows.some((r) => r.kind === "folder")) {
    items.push(
      { id: "openFolders", label: "Open all folders" },
      { id: "closeFolders", label: "Close all folders" },
    );
  }
  if (group.refs.length > 0) {
    const allHidden = group.hidden === group.refs.length;
    items.push({
      id: "toggleKind",
      label: allHidden ? "Show all in the graph" : "Hide all from the graph",
      separatorBefore: items.length > 0,
    });
  }
  if (group.kind === "remote") {
    items.push({ id: "manageRemotes", label: "Manage the remotes…", separatorBefore: true });
  }
  if (group.kind === "tag" && group.all.length > 0) {
    items.push({
      id: "pushTags",
      label: "Push the tags to a remote…",
      separatorBefore: items.length > 0,
      disabled: props.tab.readOnly ? "Read-only mode is on." : undefined,
    });
  }
  groupMenu.value = { kind: group.kind, items, x: box.right - 260, y: box.bottom + 4 };
}

function onGroupMenu(id: string) {
  const menu = groupMenu.value;
  groupMenu.value = null;
  const group = groups.value.find((g) => g.kind === menu?.kind);
  if (!menu || !group) return;
  if (id === "openFolders") setAllFolders(group.kind, group.all, false);
  else if (id === "closeFolders") setAllFolders(group.kind, group.all, true);
  else if (id === "toggleKind") emit("toggleKind", group.kind);
  else if (id === "manageRemotes") emit("manageRemotes");
  else if (id === "pushTags") emit("pushTags");
}

const indent = (depth: number) => ({ paddingLeft: `${20 + depth * 20}px` });

/** How many of these refs are hidden from the graph. */
const hiddenIn = (refs: RefInfo[]) => refs.filter((r) => props.tab.hidden.has(r.fullName)).length;

function onRefClick(ref: RefInfo) {
  const row = rowOf.value.get(ref.fullName);
  if (row !== undefined) emit("jump", row);
}
</script>

<template>
  <nav class="flex h-full flex-col text-sm" aria-label="Branches and tags">
    <div class="relative px-2 pt-2">
      <Search
        class="text-muted-foreground pointer-events-none absolute top-1/2 left-4 mt-1 size-3.5 -translate-y-1/2"
      />
      <Input
        v-model="query"
        class="h-8 pl-7 text-sm"
        placeholder="Filter branches and tags"
        aria-label="Filter branches and tags"
        @keydown.esc="query = ''"
      />
    </div>
    <button
      v-if="current"
      class="hover:bg-accent mx-2 mt-2 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 rounded-lg border px-2.5 py-2 text-left"
      :class="{ 'cursor-default': current.row === undefined }"
      :title="current.row === undefined ? current.name : 'Go to the HEAD commit'"
      @click="current.row !== undefined && emit('jump', current.row)"
    >
      <span class="flex min-w-0 items-center gap-2 font-semibold">
        <span class="bg-primary size-2 shrink-0 rounded-full" />
        <span class="truncate">{{ current.name }}</span>
        <span
          class="bg-primary text-primary-foreground shrink-0 rounded px-1 text-[10px] leading-4 font-semibold"
        >
          HEAD
        </span>
      </span>
      <span
        class="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
      >
        <span class="max-w-full min-w-0 truncate" :title="current.upstream ?? undefined">{{
          current.upstream ?? "no upstream"
        }}</span>
        <span v-if="current.upstream" class="font-mono font-semibold tabular-nums">
          <span :class="current.ahead ? 'text-status-added' : ''"> ↑{{ current.ahead }} </span>
          <span :class="current.behind ? 'text-status-modified' : ''"> ↓{{ current.behind }} </span>
        </span>
        <span v-if="current.conflicts" class="text-destructive">
          {{ current.conflicts }} conflict{{ current.conflicts === 1 ? "" : "s" }}
        </span>
        <span v-else-if="current.changes">
          {{ current.changes }} change{{ current.changes === 1 ? "" : "s" }}
        </span>
      </span>
    </button>
    <div class="mt-1 min-h-0 flex-1 overflow-y-auto">
      <p
        v-if="filtering && groups.length === 0"
        class="text-muted-foreground px-3 py-3 text-xs"
        role="status"
      >
        No branch or tag matches “{{ query.trim() }}”.
      </p>
      <section v-for="group in groups" :key="group.kind" class="border-b py-1">
        <div class="flex items-center pr-1">
          <button
            class="hover:bg-accent flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-left font-medium"
            :aria-expanded="!isCollapsed(group.kind)"
            @click="collapsed[group.kind] = !collapsed[group.kind]"
          >
            <component
              :is="isCollapsed(group.kind) ? ChevronRight : ChevronDown"
              class="size-3.5"
            />
            <component :is="group.icon" class="text-muted-foreground size-3.5" />
            {{ group.title }}
            <span class="text-muted-foreground ml-auto text-xs font-normal tabular-nums">
              {{
                group.hidden > 0
                  ? `${group.refs.length - group.hidden}/${group.refs.length}`
                  : group.refs.length
              }}
            </span>
          </button>
          <button
            class="text-muted-foreground hover:bg-accent hover:text-foreground rounded p-1.5"
            :title="`${group.title} options`"
            :aria-label="`${group.title} options`"
            aria-haspopup="menu"
            :aria-expanded="groupMenu?.kind === group.kind"
            @click="
              groupMenu?.kind === group.kind ? (groupMenu = null) : openGroupMenu(group, $event)
            "
          >
            <Ellipsis class="size-3.5" />
          </button>
        </div>

        <ul v-if="!isCollapsed(group.kind) && group.refs.length" class="pb-1">
          <li
            v-for="row in group.rows"
            :key="row.kind === 'folder' ? `d:${row.path}` : row.ref.fullName"
            class="hover:bg-accent group flex items-center rounded pr-1"
            :class="{
              'opacity-50':
                row.kind === 'ref'
                  ? tab.hidden.has(row.ref.fullName)
                  : hiddenIn(row.refs) === row.refs.length,
            }"
            :style="indent(row.depth)"
            @contextmenu.prevent="
              row.kind === 'ref' && emit('refMenu', row.ref, $event.clientX, $event.clientY)
            "
          >
            <!-- A folder -->
            <template v-if="row.kind === 'folder'">
              <button
                class="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
                :aria-expanded="!row.collapsed"
                :title="`${row.path} (${row.refs.length})`"
                @click="toggleFolder(group.kind, row.path)"
              >
                <component
                  :is="row.collapsed ? ChevronRight : ChevronDown"
                  class="size-3 shrink-0"
                />
                <component
                  :is="row.collapsed ? Folder : FolderOpen"
                  class="text-muted-foreground size-3.5 shrink-0"
                />
                <span class="truncate" :data-tip="row.path">{{ row.name }}</span>
                <span
                  v-if="row.collapsed && row.hasHead"
                  class="bg-primary size-1.5 shrink-0 rounded-full"
                  title="HEAD is in this folder"
                />
                <span class="text-muted-foreground ml-auto pl-1 text-xs">
                  {{ row.refs.length - hiddenIn(row.refs) }}/{{ row.refs.length }}
                </span>
              </button>
              <button
                class="text-muted-foreground hover:text-foreground rounded p-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                :class="{ 'opacity-100': hiddenIn(row.refs) === row.refs.length }"
                :title="
                  hiddenIn(row.refs) === row.refs.length
                    ? 'Show this folder in the graph'
                    : 'Hide this folder from the graph'
                "
                :aria-label="`${hiddenIn(row.refs) === row.refs.length ? 'Show' : 'Hide'} ${row.path}`"
                @click="
                  emit(
                    'toggleRefs',
                    row.refs.map((r) => r.fullName),
                  )
                "
              >
                <component
                  :is="hiddenIn(row.refs) === row.refs.length ? EyeOff : Eye"
                  class="size-3.5"
                />
              </button>
            </template>

            <!-- A branch, a remote branch or a tag -->
            <template v-else>
              <button
                class="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
                :class="{ 'cursor-default': !rowOf.has(row.ref.fullName) }"
                :title="row.ref.fullName"
                @click="onRefClick(row.ref)"
              >
                <span
                  class="truncate"
                  :class="{ 'font-semibold': row.ref.isHead }"
                  :data-tip="row.ref.name"
                >
                  <template v-if="parts(row.label)">
                    {{ parts(row.label)?.before
                    }}<mark class="bg-primary/20 rounded-sm text-inherit">{{
                      parts(row.label)?.match
                    }}</mark
                    >{{ parts(row.label)?.after }}
                  </template>
                  <template v-else>{{ row.label }}</template>
                </span>
                <span
                  v-if="row.ref.isHead"
                  class="bg-primary text-primary-foreground rounded px-1 text-[10px] leading-4 font-semibold"
                >
                  HEAD
                </span>
                <FolderGit2
                  v-if="elsewhereOf(row.ref)"
                  class="text-muted-foreground size-3.5 shrink-0"
                  :title="`Checked out in ${elsewhereOf(row.ref)?.path}`"
                />
              </button>
              <button
                v-if="badgeOf(row.ref)"
                class="shrink-0 rounded p-1"
                :title="badgeOf(row.ref)?.title"
                :aria-label="badgeOf(row.ref)?.title"
                @click="emit('openPr', badgeOf(row.ref)!.id, $event.clientX, $event.clientY)"
              >
                <svg
                  viewBox="0 0 24 24"
                  class="size-3.5"
                  fill="none"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  :style="{ stroke: badgeOf(row.ref)!.color }"
                >
                  <path :d="ICON_PATHS[badgeOf(row.ref)!.icon]" />
                </svg>
              </button>
              <button
                v-if="laneOf.has(row.ref.fullName)"
                class="text-muted-foreground hover:text-foreground rounded p-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                :class="{
                  'text-foreground opacity-100': tab.highlightLane === laneOf.get(row.ref.fullName),
                }"
                :title="
                  tab.highlightLane === laneOf.get(row.ref.fullName)
                    ? 'Remove the highlight'
                    : 'Highlight this branch'
                "
                :aria-label="`Highlight ${row.ref.name}`"
                :aria-pressed="tab.highlightLane === laneOf.get(row.ref.fullName)"
                @click="emit('toggleHighlight', laneOf.get(row.ref.fullName)!)"
              >
                <Focus class="size-3.5" />
              </button>
              <button
                class="text-muted-foreground hover:text-foreground rounded p-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                :class="{ 'opacity-100': tab.hidden.has(row.ref.fullName) }"
                :title="tab.hidden.has(row.ref.fullName) ? 'Show in graph' : 'Hide from graph'"
                :aria-label="`${tab.hidden.has(row.ref.fullName) ? 'Show' : 'Hide'} ${row.ref.name}`"
                @click="emit('toggleRef', row.ref.fullName)"
              >
                <component :is="tab.hidden.has(row.ref.fullName) ? EyeOff : Eye" class="size-3.5" />
              </button>
            </template>
          </li>
        </ul>
        <p v-else-if="!group.refs.length" class="text-muted-foreground px-7 py-1 text-xs">None</p>
      </section>
      <section v-if="tab.worktrees.length > 1" class="border-b py-1">
        <div class="flex items-center">
          <button
            class="hover:bg-accent flex min-w-0 flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-left font-medium"
            :aria-expanded="!worktreesCollapsed"
            @click="worktreesCollapsed = !worktreesCollapsed"
          >
            <component :is="worktreesCollapsed ? ChevronRight : ChevronDown" class="size-3.5" />
            <FolderGit2 class="text-muted-foreground size-3.5" />
            Worktrees
            <span class="text-muted-foreground ml-auto text-xs font-normal">
              {{ tab.worktrees.length }}
            </span>
          </button>
          <button
            class="text-muted-foreground hover:text-foreground mr-1 rounded p-1 disabled:opacity-50"
            :disabled="tab.readOnly"
            title="New working tree"
            aria-label="New working tree"
            @click="emit('createWorktree')"
          >
            <Plus class="size-3.5" />
          </button>
        </div>
        <ul v-if="!worktreesCollapsed" class="pb-1">
          <li
            v-for="tree in tab.worktrees"
            :key="tree.path"
            @contextmenu.prevent="emit('worktreeMenu', tree, $event.clientX, $event.clientY)"
          >
            <button
              class="hover:bg-accent flex w-full items-center gap-1.5 rounded py-1 pr-2 pl-7 text-left"
              :class="{ 'opacity-60': tree.prunable !== null }"
              :title="tree.path"
              :disabled="tree.prunable !== null"
              @click="emit('openWorktree', tree)"
            >
              <span class="min-w-0 flex-1">
                <span
                  class="block truncate"
                  :class="{ 'font-semibold': samePath(tree.path, tab.path) }"
                  :data-tip="tree.path"
                >
                  {{ folderName(tree.path) }}
                </span>
                <span class="text-muted-foreground block truncate text-xs">
                  {{ tree.branch ?? (tree.detached ? "detached HEAD" : "bare") }}
                  <template v-if="tree.prunable !== null"> · folder gone</template>
                </span>
              </span>
              <span
                v-if="tree.isMain"
                class="bg-muted text-muted-foreground rounded px-1 text-[10px] leading-4"
              >
                main
              </span>
              <Lock
                v-if="tree.locked !== null"
                class="text-muted-foreground size-3"
                :title="tree.locked ? `Locked: ${tree.locked}` : 'Locked'"
              />
              <span
                v-if="tree.dirty"
                class="size-1.5 shrink-0 rounded-full bg-status-modified"
                title="Uncommitted changes"
              />
            </button>
          </li>
        </ul>
      </section>
      <section v-if="tab.stashes.length" class="border-b py-1">
        <div class="flex items-center pr-1">
          <button
            class="hover:bg-accent flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-left font-medium"
            :aria-expanded="!stashesCollapsed"
            @click="stashesCollapsed = !stashesCollapsed"
          >
            <component :is="stashesCollapsed ? ChevronRight : ChevronDown" class="size-3.5" />
            <Archive class="text-muted-foreground size-3.5" />
            Stashes
            <span class="text-muted-foreground ml-auto text-xs font-normal">
              {{ tab.stashes.length }}
            </span>
          </button>
          <button
            class="text-muted-foreground hover:bg-accent hover:text-foreground rounded p-1.5"
            :title="
              stashesHidden ? 'Show the stashes in the graph' : 'Hide the stashes from the graph'
            "
            :aria-label="
              stashesHidden ? 'Show the stashes in the graph' : 'Hide the stashes from the graph'
            "
            @click="emit('toggleRef', STASH_REF)"
          >
            <component :is="stashesHidden ? EyeOff : Eye" class="size-3.5" />
          </button>
        </div>
        <ul v-if="!stashesCollapsed" class="pb-1">
          <li
            v-for="stash in tab.stashes"
            :key="stash.id"
            class="hover:bg-accent group rounded py-1 pr-1 pl-7"
          >
            <div class="truncate" :title="stash.message">{{ stash.message }}</div>
            <div class="text-muted-foreground flex items-center gap-1 text-xs">
              <span>{{ stash.reference }}</span>
              <span class="ml-auto flex gap-0.5">
                <button
                  class="hover:bg-background rounded px-1.5 py-0.5 disabled:opacity-50"
                  :disabled="tab.readOnly"
                  title="Apply and keep the stash"
                  @click="emit('stash', 'apply', stash)"
                >
                  Apply
                </button>
                <button
                  class="hover:bg-background rounded px-1.5 py-0.5 disabled:opacity-50"
                  :disabled="tab.readOnly"
                  title="Apply and remove the stash"
                  @click="emit('stash', 'pop', stash)"
                >
                  Pop
                </button>
                <button
                  class="hover:bg-background text-destructive rounded px-1.5 py-0.5 disabled:opacity-50"
                  :disabled="tab.readOnly"
                  title="Remove the stash"
                  @click="emit('stash', 'drop', stash)"
                >
                  Drop
                </button>
              </span>
            </div>
          </li>
        </ul>
      </section>
    </div>
    <ContextMenu
      v-if="groupMenu"
      :items="groupMenu.items"
      :x="groupMenu.x"
      :y="groupMenu.y"
      @select="onGroupMenu"
      @close="groupMenu = null"
    />
  </nav>
</template>
