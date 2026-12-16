<script setup lang="ts">
import {
  ChevronDown,
  ChevronRight,
  FoldVertical,
  GripVertical,
  History,
  LayoutList,
  ListTree,
  Minus,
  Plus,
  Search,
  Trash2,
  UnfoldVertical,
} from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import StageCheck from "@/components/StageCheck.vue";
import { useFileMenu } from "@/composables/useFileMenu";
import { useWorkingView } from "@/composables/useWorkingView";
import { type RepoTab, useWorkspace } from "@/composables/useWorkspace";
import type { Area, FileState, StatusEntry } from "@/lib/api";
import { addCoAuthor } from "@/lib/coAuthors";
import { buildTree, type FileRow, folderPaths, mergeStatus, type TreeRow } from "@/lib/workingTree";

const props = defineProps<{ tab: RepoTab }>();
const workspace = useWorkspace();
const { openFileMenu } = useFileMenu();

/** Longest summary line before it is flagged (a convention, not a limit). */
const SUMMARY_SOFT_LIMIT = 72;

const STATE: Record<FileState, { letter: string; label: string; classes: string }> = {
  added: { letter: "A", label: "Added", classes: "text-status-added" },
  modified: { letter: "M", label: "Modified", classes: "text-status-modified" },
  deleted: { letter: "D", label: "Deleted", classes: "text-status-deleted" },
  renamed: { letter: "R", label: "Renamed", classes: "text-status-renamed" },
  copied: { letter: "C", label: "Copied", classes: "text-status-renamed" },
  typeChanged: {
    letter: "T",
    label: "Type changed",
    classes: "text-lane-05",
  },
  untracked: { letter: "U", label: "Untracked", classes: "text-muted-foreground" },
};

const sections = computed(() => [
  {
    area: "unstaged" as Area,
    title: "Unstaged",
    entries: props.tab.status?.unstaged ?? [],
    moveLabel: "Stage",
    moveAllLabel: "Stage all",
  },
  {
    area: "staged" as Area,
    title: "Staged",
    entries: props.tab.status?.staged ?? [],
    moveLabel: "Unstage",
    moveAllLabel: "Unstage all",
  },
]);

const blocked = computed(() => props.tab.readOnly || props.tab.busy);

function split(path: string): { dir: string; name: string } {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const slash = trimmed.lastIndexOf("/");
  const name = path.slice(slash + 1);
  return slash === -1 ? { dir: "", name } : { dir: path.slice(0, slash + 1), name };
}

const isOpen = (entry: StatusEntry, area: Area) =>
  props.tab.workDiff?.entry.path === entry.path && props.tab.workDiff.area === area;

function move(area: Area, entries: StatusEntry[]) {
  const paths = entries.map((entry) => entry.path);
  if (paths.length === 0) return;
  if (area === "unstaged") void workspace.stage(props.tab, paths);
  else void workspace.unstage(props.tab, paths);
}

// ---------- the two layouts ----------

const { view, setView } = useWorkingView();

const rows = computed(() =>
  mergeStatus(props.tab.status?.staged ?? [], props.tab.status?.unstaged ?? []),
);
const stagedRows = computed(() => rows.value.filter((row) => row.stage === "staged").length);
const partialRows = computed(() => rows.value.filter((row) => row.stage === "partial").length);
const meter = computed(() => {
  const total = rows.value.length || 1;
  return { full: (stagedRows.value / total) * 100, partial: (partialRows.value / total) * 100 };
});

function stagePaths(paths: string[]) {
  if (paths.length > 0) void workspace.stage(props.tab, paths);
}
function unstagePaths(paths: string[]) {
  if (paths.length > 0) void workspace.unstage(props.tab, paths);
}

// Drag a file from one list to the other (the buttons do the same).
const dragged = ref<{ path: string; area: Area } | null>(null);
const overArea = ref<Area | null>(null);
function onDragStart(entry: StatusEntry, area: Area, event: DragEvent) {
  if (blocked.value) return event.preventDefault();
  dragged.value = { path: entry.path, area };
  event.dataTransfer?.setData("text/plain", entry.path);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
}
function onDragOver(area: Area, event: DragEvent) {
  if (!dragged.value || dragged.value.area === area) return;
  event.preventDefault();
  overArea.value = area;
}
function onDrop(area: Area, event: DragEvent) {
  const item = dragged.value;
  endDrag();
  if (!item || item.area === area) return;
  event.preventDefault();
  move(item.area, [{ path: item.path } as StatusEntry]);
}
function endDrag() {
  dragged.value = null;
  overArea.value = null;
}

// The tree: folders can be closed, and the files filtered by name.
const filter = ref("");
const collapsed = ref(new Set<string>());
watch(
  () => props.tab.id,
  () => {
    filter.value = "";
    collapsed.value = new Set();
  },
);
const shownRows = computed(() => {
  const text = filter.value.trim().toLowerCase();
  return text ? rows.value.filter((row) => row.path.toLowerCase().includes(text)) : rows.value;
});
const tree = computed(() => buildTree(shownRows.value, collapsed.value));
const allFolded = computed(() => {
  const paths = folderPaths(shownRows.value);
  return paths.length > 0 && paths.every((path) => collapsed.value.has(path));
});
function toggleFolded(path: string) {
  const next = new Set(collapsed.value);
  if (!next.delete(path)) next.add(path);
  collapsed.value = next;
}
function toggleAllFolded() {
  collapsed.value = allFolded.value ? new Set() : new Set(folderPaths(shownRows.value));
}
function toggleFile(row: FileRow) {
  if (row.stage === "staged") unstagePaths([row.path]);
  else stagePaths([row.path]);
}
function toggleFolder(folder: Extract<TreeRow, { kind: "folder" }>) {
  if (folder.stage === "staged") unstagePaths(folder.files.map((row) => row.path));
  else stagePaths(folder.files.filter((row) => row.stage !== "staged").map((row) => row.path));
}
function openRow(row: FileRow) {
  workspace.openWorkDiff(props.tab, row.entry, row.unstaged ? "unstaged" : "staged");
}
const isRowOpen = (row: FileRow) => props.tab.workDiff?.entry.path === row.path;
const folderLabel = (folder: Extract<TreeRow, { kind: "folder" }>) =>
  folder.stage === "staged"
    ? `Unstage everything in ${folder.path}`
    : `Stage everything in ${folder.path}`;

// ---------- discarding ----------

const discarding = ref<StatusEntry[] | null>(null);

function askDiscard(entries: StatusEntry[]) {
  if (entries.length > 0) discarding.value = entries;
}

function confirmDiscard() {
  const entries = discarding.value;
  discarding.value = null;
  if (entries)
    void workspace.discard(
      props.tab,
      entries.map((entry) => entry.path),
    );
}

// ---------- recovering discarded changes ----------

const showSnapshots = ref(false);

function toggleSnapshots() {
  showSnapshots.value = !showSnapshots.value;
  if (showSnapshots.value) void workspace.loadSnapshots(props.tab);
}

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short", dateStyle: "short" });

// ---------- commit box ----------

const summary = computed({
  get: () => props.tab.draft.summary,
  set: (value: string) => workspace.updateDraft(props.tab, { summary: value }),
});
const body = computed({
  get: () => props.tab.draft.body,
  set: (value: string) => workspace.updateDraft(props.tab, { body: value }),
});

/** People who can be credited: the authors of the repository who have an address. */
const coAuthors = computed(() => props.tab.authors.filter((author) => author.email !== ""));

function onCoAuthor(event: Event) {
  const select = event.target as HTMLSelectElement;
  const author = coAuthors.value[Number(select.value)];
  select.value = "";
  if (author) body.value = addCoAuthor(body.value, author);
}

const stagedCount = computed(() => props.tab.status?.staged.length ?? 0);
const canCommit = computed(
  () =>
    !blocked.value &&
    summary.value.trim().length > 0 &&
    (stagedCount.value > 0 || props.tab.draft.amend),
);
const commitLabel = computed(() => {
  if (props.tab.draft.amend) return "Amend commit";
  const files = stagedCount.value
    ? ` ${stagedCount.value} file${stagedCount.value === 1 ? "" : "s"}`
    : "";
  const branch = props.tab.status?.branch ? ` to ${props.tab.status.branch}` : "";
  return `Commit${files}${branch}`;
});
const commitHint = computed(() => {
  if (props.tab.readOnly) return "Read-only mode is on.";
  if (summary.value.trim() === "") return "Write a summary to commit.";
  if (stagedCount.value === 0 && !props.tab.draft.amend) return "Stage some changes to commit.";
  return "";
});

function onMessageKeydown(event: KeyboardEvent) {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && canCommit.value) {
    event.preventDefault();
    void workspace.commit(props.tab);
  }
}
</script>

<template>
  <aside class="flex h-full flex-col text-sm" aria-label="Working tree">
    <div class="min-h-0 flex-1 overflow-y-auto">
      <header class="border-b px-4 py-3">
        <div class="flex items-center gap-2">
          <h2 class="text-base font-semibold">Working tree</h2>
          <div
            class="ml-auto inline-flex overflow-hidden rounded-md border"
            role="group"
            aria-label="Layout of the changes"
          >
            <button
              v-for="option in [
                { id: 'zones', label: 'Two lists: unstaged and staged', icon: LayoutList },
                { id: 'tree', label: 'One tree of folders', icon: ListTree },
              ] as const"
              :key="option.id"
              class="hover:bg-accent p-1.5"
              :class="view === option.id ? 'bg-accent text-foreground' : 'text-muted-foreground'"
              :aria-pressed="view === option.id"
              :aria-label="option.label"
              :title="option.label"
              @click="setView(option.id)"
            >
              <component :is="option.icon" class="size-3.5" />
            </button>
          </div>
        </div>
        <p class="text-muted-foreground text-xs">
          <template v-if="tab.status?.branch">on {{ tab.status.branch }}</template>
          <template v-else-if="tab.status?.detached">detached HEAD</template>
          <template v-if="tab.status?.upstream">
            · {{ tab.status.upstream }}
            <template v-if="tab.status.ahead"> ↑{{ tab.status.ahead }}</template>
            <template v-if="tab.status.behind"> ↓{{ tab.status.behind }}</template>
          </template>
        </p>
        <p
          v-if="tab.readOnly"
          class="bg-muted text-muted-foreground mt-2 rounded px-2 py-1 text-xs"
        >
          Read-only mode: nothing can be changed from here.
        </p>
      </header>

      <section v-if="tab.status?.conflicted.length" class="border-b px-4 py-3">
        <h3 class="text-destructive mb-1 text-xs font-medium">
          Conflicts ({{ tab.status.conflicted.length }})
        </h3>
        <ul class="font-mono text-xs">
          <li v-for="conflict in tab.status.conflicted" :key="conflict.path" class="truncate">
            {{ conflict.code }} {{ conflict.path }}
          </li>
        </ul>
        <p class="text-muted-foreground mt-1 text-xs">
          Resolve them in your editor or the terminal for now.
        </p>
      </section>

      <template v-if="view === 'zones'">
        <section
          v-for="section in sections"
          :key="section.area"
          class="mx-2.5 my-2 overflow-hidden rounded-lg border transition-shadow"
          :class="{
            'border-primary ring-primary/25 ring-2': overArea === section.area,
            'bg-status-added/5': section.area === 'staged',
          }"
          :aria-label="section.title"
          @dragover="onDragOver(section.area, $event)"
          @dragleave="overArea === section.area && (overArea = null)"
          @drop="onDrop(section.area, $event)"
        >
          <div class="flex items-center gap-2 border-b px-2.5 py-1.5">
            <h3 class="text-xs font-semibold">{{ section.title }}</h3>
            <span class="text-muted-foreground font-mono text-[11px]">{{
              section.entries.length
            }}</span>
            <div class="ml-auto flex gap-1">
              <Button
                v-if="section.area === 'unstaged' && section.entries.length"
                size="sm"
                variant="ghost"
                class="h-6 px-2 text-xs"
                :disabled="blocked"
                @click="askDiscard(section.entries)"
              >
                Discard all
              </Button>
              <Button
                v-if="section.entries.length"
                size="sm"
                variant="outline"
                class="h-6 px-2 text-xs"
                :disabled="blocked"
                @click="move(section.area, section.entries)"
              >
                {{ section.moveAllLabel }}
              </Button>
            </div>
          </div>
          <p
            v-if="!section.entries.length"
            class="text-muted-foreground m-2 rounded-md border border-dashed px-2 py-3 text-center text-xs"
          >
            {{
              section.area === "staged"
                ? "Nothing staged. Drag a file here or press Stage."
                : "No unstaged changes."
            }}
          </p>
          <ul>
            <li
              v-for="entry in section.entries"
              :key="`${section.area}:${entry.path}`"
              class="hover:bg-accent group flex items-center gap-1 py-0.5 pr-1.5 pl-1"
              :class="{
                'bg-accent': isOpen(entry, section.area),
                'opacity-40': dragged?.path === entry.path && dragged.area === section.area,
              }"
              :draggable="!blocked"
              @dragstart="onDragStart(entry, section.area, $event)"
              @dragend="endDrag"
            >
              <GripVertical
                class="text-muted-foreground size-3.5 shrink-0"
                :class="blocked ? 'opacity-30' : 'cursor-grab'"
                aria-hidden="true"
              />
              <button
                class="flex min-w-0 flex-1 items-center gap-2 px-1 py-1 text-left"
                :title="entry.oldPath ? `${entry.oldPath} → ${entry.path}` : entry.path"
                @click="workspace.openWorkDiff(tab, entry, section.area)"
                @contextmenu="openFileMenu(entry.path, $event, entry.state === 'untracked')"
              >
                <span
                  class="w-4 shrink-0 text-center text-xs font-bold"
                  :class="STATE[entry.state].classes"
                  :title="STATE[entry.state].label"
                >
                  {{ STATE[entry.state].letter }}
                </span>
                <span class="min-w-0 flex-1 truncate text-xs">
                  <span class="text-muted-foreground">{{ split(entry.path).dir }}</span>{{
                    split(entry.path).name
                  }}
                </span>
              </button>
              <button
                v-if="section.area === 'unstaged'"
                class="text-muted-foreground hover:text-destructive rounded p-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-30"
                :disabled="blocked"
                :aria-label="`Discard changes to ${entry.path}`"
                title="Discard changes"
                @click="askDiscard([entry])"
              >
                <Trash2 class="size-3.5" />
              </button>
              <button
                class="hover:bg-primary hover:text-primary-foreground hover:border-primary flex shrink-0 items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold disabled:opacity-30"
                :disabled="blocked"
                :aria-label="`${section.moveLabel} ${entry.path}`"
                @click="move(section.area, [entry])"
              >
                <component :is="section.area === 'unstaged' ? Plus : Minus" class="size-3" />
                {{ section.moveLabel }}
              </button>
            </li>
          </ul>
        </section>
      </template>

      <section v-else aria-label="Changes">
        <div class="space-y-1.5 border-b px-4 py-2.5">
          <div class="flex items-baseline justify-between gap-2 text-xs">
            <span>
              <strong class="tabular-nums">{{ stagedRows }}</strong> of {{ rows.length }} file{{
                rows.length === 1 ? "" : "s"
              }}
              staged<template v-if="partialRows"> · {{ partialRows }} partial</template>
            </span>
          </div>
          <div class="bg-muted flex h-1.5 overflow-hidden rounded-full" aria-hidden="true">
            <i class="block h-full bg-status-added" :style="{ width: `${meter.full}%` }" />
            <i class="block h-full bg-status-added/45" :style="{ width: `${meter.partial}%` }" />
          </div>
        </div>
        <div class="flex items-center gap-1.5 border-b px-2.5 py-2">
          <div class="relative min-w-0 flex-1">
            <Search
              class="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2"
            />
            <input
              v-model="filter"
              class="border-input bg-background focus-visible:ring-ring/50 w-full rounded-md border py-1 pr-2 pl-7 text-xs outline-none focus-visible:ring-2"
              placeholder="Filter files"
              aria-label="Filter files"
            />
          </div>
          <Button
            size="icon"
            variant="ghost"
            class="size-7"
            :disabled="folderPaths(shownRows).length === 0"
            :aria-label="allFolded ? 'Expand all folders' : 'Collapse all folders'"
            :title="allFolded ? 'Expand all folders' : 'Collapse all folders'"
            @click="toggleAllFolded"
          >
            <component :is="allFolded ? UnfoldVertical : FoldVertical" class="size-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            class="h-7 px-2 text-xs"
            :disabled="blocked || stagedRows === rows.length"
            @click="stagePaths(rows.filter((row) => row.stage !== 'staged').map((row) => row.path))"
          >
            Stage all
          </Button>
        </div>
        <p v-if="!rows.length" class="text-muted-foreground px-4 py-3 text-xs">
          No changes in the working tree.
        </p>
        <p v-else-if="!tree.length" class="text-muted-foreground px-4 py-3 text-xs">
          No file matches “{{ filter }}”.
        </p>
        <ul class="py-1">
          <template
            v-for="item in tree"
            :key="item.kind === 'folder' ? `d:${item.path}` : item.row.path"
          >
            <li
              v-if="item.kind === 'folder'"
              class="hover:bg-accent flex items-center gap-1.5 py-1 pr-3"
              :style="{ paddingLeft: `${8 + item.depth * 14}px` }"
            >
              <button
                class="text-muted-foreground hover:text-foreground rounded p-0.5"
                :aria-expanded="!item.collapsed"
                :aria-label="`${item.collapsed ? 'Expand' : 'Collapse'} ${item.path}`"
                @click="toggleFolded(item.path)"
              >
                <component :is="item.collapsed ? ChevronRight : ChevronDown" class="size-3.5" />
              </button>
              <StageCheck
                :state="item.stage"
                :label="folderLabel(item)"
                :disabled="blocked"
                @toggle="toggleFolder(item)"
              />
              <button
                class="min-w-0 flex-1 text-left text-xs font-semibold"
                :title="item.path"
                @click="toggleFolded(item.path)"
              >
                <span class="block truncate" :data-tip="item.path">{{ item.name }}/</span>
              </button>
              <span class="text-muted-foreground font-mono text-[11px]">{{
                item.files.length
              }}</span>
            </li>
            <li
              v-else
              class="hover:bg-accent group flex items-center gap-1.5 py-1 pr-2"
              :class="{ 'bg-accent': isRowOpen(item.row) }"
              :style="{ paddingLeft: `${8 + item.depth * 14 + 20}px` }"
            >
              <StageCheck
                :state="item.row.stage"
                :label="`${item.row.stage === 'staged' ? 'Unstage' : 'Stage'} ${item.row.path}`"
                :disabled="blocked"
                @toggle="toggleFile(item.row)"
              />
              <button
                class="flex min-w-0 flex-1 items-center gap-2 text-left"
                :title="
                  item.row.entry.oldPath
                    ? `${item.row.entry.oldPath} → ${item.row.path}`
                    : item.row.path
                "
                @click="openRow(item.row)"
                @contextmenu="
                  openFileMenu(item.row.path, $event, item.row.entry.state === 'untracked')
                "
              >
                <span
                  class="w-4 shrink-0 text-center text-xs font-bold"
                  :class="STATE[item.row.entry.state].classes"
                  :title="STATE[item.row.entry.state].label"
                >
                  {{ STATE[item.row.entry.state].letter }}
                </span>
                <span
                  class="min-w-0 flex-1 truncate text-xs"
                  :data-tip="
                    item.row.entry.oldPath
                      ? `${item.row.entry.oldPath} → ${item.row.path}`
                      : item.row.path
                  "
                  >{{ item.name }}</span
                >
              </button>
              <span
                v-if="item.row.stage === 'partial'"
                class="text-muted-foreground shrink-0 rounded border px-1 text-[10px]"
                title="Some changes of this file are staged"
              >
                partial
              </span>
              <button
                v-if="item.row.unstaged"
                class="text-muted-foreground hover:text-destructive rounded p-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-30"
                :disabled="blocked"
                :aria-label="`Discard changes to ${item.row.path}`"
                title="Discard changes"
                @click="askDiscard([item.row.unstaged])"
              >
                <Trash2 class="size-3.5" />
              </button>
            </li>
          </template>
        </ul>
      </section>

      <section class="px-4 py-2">
        <button
          class="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-xs"
          :aria-expanded="showSnapshots"
          @click="toggleSnapshots"
        >
          <History class="size-3.5" />
          Recently discarded
        </button>
        <ul v-if="showSnapshots" class="mt-2 space-y-1">
          <li v-if="!tab.snapshots.length" class="text-muted-foreground text-xs">Nothing saved.</li>
          <li
            v-for="snapshot in tab.snapshots"
            :key="snapshot.reference"
            class="flex items-center gap-2 rounded border px-2 py-1 text-xs"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate" :title="snapshot.paths.join('\n')">
                {{ snapshot.paths.length }} file{{ snapshot.paths.length === 1 ? "" : "s" }} ·
                {{ snapshot.description }}
              </span>
              <span class="text-muted-foreground">
                {{ timeFormat.format(new Date(snapshot.time * 1000)) }}
              </span>
            </span>
            <Button
              size="sm"
              variant="outline"
              class="h-6 px-2 text-xs"
              :disabled="blocked"
              @click="workspace.restoreSnapshot(tab, snapshot.reference)"
            >
              Restore
            </Button>
          </li>
        </ul>
      </section>
    </div>

    <form class="space-y-2 border-t p-3" @submit.prevent="workspace.commit(tab)">
      <div class="relative">
        <input
          v-model="summary"
          class="border-input bg-background focus-visible:ring-ring/50 w-full rounded-md border px-3 py-1.5 pr-14 text-sm outline-none focus-visible:ring-2"
          placeholder="Summary"
          aria-label="Commit summary"
          :disabled="tab.busy"
          @keydown="onMessageKeydown"
        />
        <span
          class="absolute top-1/2 right-2 -translate-y-1/2 text-xs"
          :class="
            summary.length > SUMMARY_SOFT_LIMIT ? 'text-destructive' : 'text-muted-foreground'
          "
          :title="`Summaries are usually kept under ${SUMMARY_SOFT_LIMIT} characters`"
        >
          {{ summary.length }}/{{ SUMMARY_SOFT_LIMIT }}
        </span>
      </div>
      <Textarea
        v-model="body"
        class="min-h-20 text-sm"
        placeholder="Description (optional)"
        aria-label="Commit description"
        :disabled="tab.busy"
        @keydown="onMessageKeydown"
      />
      <select
        v-if="coAuthors.length > 0"
        class="border-input bg-background text-muted-foreground h-7 w-full rounded-md border px-2 text-xs"
        aria-label="Add a co-author"
        title="Adds a Co-authored-by line to the description"
        :disabled="tab.busy"
        @change="onCoAuthor"
      >
        <option value="">Add a co-author…</option>
        <option v-for="(author, index) in coAuthors" :key="author.name" :value="index">
          {{ author.name }} &lt;{{ author.email }}&gt;
        </option>
      </select>
      <label class="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          :checked="tab.draft.amend"
          :disabled="blocked || !tab.status?.head"
          @change="workspace.setAmend(tab, ($event.target as HTMLInputElement).checked)"
        />
        Amend the last commit
      </label>

      <div
        v-if="
          tab.writeError &&
          ['hookFailed', 'signingFailed', 'nothingToCommit'].includes(tab.writeError.kind)
        "
        class="border-destructive/50 rounded border p-2 text-xs"
        role="alert"
      >
        <p class="text-destructive font-medium">
          {{
            tab.writeError.kind === "hookFailed"
              ? "A hook rejected the commit"
              : tab.writeError.kind === "signingFailed"
                ? "The commit could not be signed"
                : "Nothing to commit"
          }}
        </p>
        <pre
          class="text-muted-foreground mt-1 max-h-40 overflow-auto font-mono whitespace-pre-wrap"
          >{{ tab.writeError.message }}</pre>
      </div>

      <Button
        type="submit"
        class="w-full"
        :disabled="!canCommit"
        :title="commitHint || commitLabel"
      >
        <span class="min-w-0 truncate">{{ commitLabel }}</span>
      </Button>
      <p v-if="commitHint" class="text-muted-foreground text-center text-xs">{{ commitHint }}</p>
    </form>

    <Dialog :open="discarding !== null" @update:open="(open) => !open && (discarding = null)">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard changes?</DialogTitle>
          <DialogDescription>
            The unstaged changes of
            {{ discarding?.length === 1 ? "this file" : `these ${discarding?.length} files` }}
            will be removed from the working tree. A copy is kept, so you can undo this from the
            notice that follows or from “Recently discarded”.
          </DialogDescription>
        </DialogHeader>
        <ul class="bg-muted max-h-40 overflow-auto rounded p-2 font-mono text-xs">
          <li v-for="entry in discarding" :key="entry.path" class="truncate">
            {{ entry.path }}
            <span v-if="entry.state === 'untracked'" class="text-muted-foreground">
              (untracked: the file will be deleted)
            </span>
          </li>
        </ul>
        <DialogFooter>
          <Button variant="outline" @click="discarding = null">Cancel</Button>
          <Button variant="destructive" @click="confirmDiscard">Discard</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </aside>
</template>
