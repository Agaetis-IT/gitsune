<script setup lang="ts">
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FoldVertical,
  LayoutList,
  ListTree,
  Loader,
  UnfoldVertical,
} from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useCommitFilesView } from "@/composables/useCommitFilesView";
import { useFileMenu } from "@/composables/useFileMenu";
import type { ChangeStatus, CommitDetail, FileChange, GraphRow } from "@/lib/api";
import type { HostedRepo } from "@/lib/remoteUrl";
import { diffBlocks } from "@/lib/diffBlocks";
import { buildFileTree, folderPathsOf } from "@/lib/fileTree";
import { splitTickets } from "@/lib/tickets";

const props = defineProps<{
  commit: GraphRow | null;
  /** The commit it is compared with (old side); `null` for a commit alone. */
  base: GraphRow | null;
  /** The commit is compared with the working tree. */
  worktree?: boolean;
  detail: CommitDetail | null;
  loading: boolean;
  error: string;
  /** Path of the file whose diff is open. */
  openPath: string | null;
  /** The hosting service of the repository; without it, ticket references stay plain text. */
  hosted: HostedRepo | null;
}>();
const emit = defineEmits<{
  openFile: [file: FileChange];
  openTicket: [ticket: string];
  endCompare: [];
}>();

const { openFileMenu } = useFileMenu();
const copied = ref(false);
let resetTimer: ReturnType<typeof setTimeout> | undefined;

const { view: filesView, setView: setFilesView } = useCommitFilesView();
const collapsed = ref(new Set<string>());
const files = computed(() => props.detail?.files ?? []);
const fileTree = computed(() => buildFileTree(files.value, collapsed.value));
const allFolded = computed(() => {
  const paths = folderPathsOf(files.value);
  return paths.length > 0 && paths.every((path) => collapsed.value.has(path));
});
function toggleFolded(path: string) {
  const next = new Set(collapsed.value);
  if (!next.delete(path)) next.add(path);
  collapsed.value = next;
}
function toggleAllFolded() {
  collapsed.value = allFolded.value ? new Set() : new Set(folderPathsOf(files.value));
}
const fileTitle = (file: FileChange) =>
  file.oldPath ? `${file.oldPath} → ${file.path}` : file.path;

watch(
  () => props.commit?.id,
  () => {
    copied.value = false;
    collapsed.value = new Set();
  },
);

async function copyId() {
  if (!props.commit) return;
  try {
    await navigator.clipboard.writeText(props.commit.id);
    copied.value = true;
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => (copied.value = false), 1500);
  } catch {
    // Clipboard unavailable: nothing to do.
  }
}

const titleParts = computed(() => splitTickets(props.commit?.summary ?? ""));
const bodyParts = computed(() => splitTickets(body.value));

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });

/** Message without its first line (shown as the title). */
const body = computed(() => {
  const message = props.detail?.message ?? "";
  const newline = message.indexOf("\n");
  return newline === -1 ? "" : message.slice(newline + 1).trim();
});

const STATUS: Record<ChangeStatus, { letter: string; label: string; classes: string }> = {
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
};

function split(path: string): { dir: string; name: string } {
  const slash = path.lastIndexOf("/");
  return slash === -1
    ? { dir: "", name: path }
    : { dir: path.slice(0, slash + 1), name: path.slice(slash + 1) };
}
</script>

<template>
  <aside class="h-full overflow-y-auto p-4 text-sm" aria-label="Commit details">
    <div v-if="!commit" class="text-muted-foreground space-y-2">
      <p>Select a commit to see its details.</p>
      <p class="text-xs">Shift-click a second commit to see what changed between the two.</p>
      <p class="text-xs">
        Double-click the last commit of a branch, or its label, to switch to that branch.
        Double-click a remote branch label to reset the local branch that follows it to that commit.
      </p>
    </div>
    <template v-else>
      <div
        v-if="worktree"
        class="bg-accent mb-3 flex items-start gap-2 rounded border px-2 py-1.5 text-xs"
        role="status"
      >
        <div class="min-w-0 flex-1">
          <div class="font-medium">Compared with the working tree</div>
          <div class="text-muted-foreground">
            What changed since this commit, staged or not (untracked files aside).
          </div>
        </div>
        <button
          class="text-muted-foreground hover:text-foreground shrink-0 rounded px-1"
          @click="emit('endCompare')"
        >
          Close
        </button>
      </div>
      <div
        v-else-if="base"
        class="bg-accent mb-3 flex items-start gap-2 rounded border px-2 py-1.5 text-xs"
        role="status"
      >
        <div class="min-w-0 flex-1">
          <div class="font-medium">Comparing two commits</div>
          <div class="text-muted-foreground truncate" :title="base.summary">
            <code>{{ base.id.slice(0, 8) }}</code> {{ base.summary }}
          </div>
          <div class="text-muted-foreground">↓ to the newer one, shown below</div>
        </div>
        <button
          class="text-muted-foreground hover:text-foreground shrink-0 rounded px-1"
          @click="emit('endCompare')"
        >
          Close
        </button>
      </div>
      <h2 class="text-base leading-snug font-semibold break-words">
        <template v-for="(part, index) in titleParts" :key="index">
          <button
            v-if="part.ticket && hosted"
            class="text-primary underline-offset-2 hover:underline"
            :title="`Open ticket ${part.ticket}`"
            @click="emit('openTicket', part.ticket)"
          >
            {{ part.text }}
          </button>
          <template v-else>{{ part.text }}</template>
        </template>
      </h2>
      <p v-if="body" class="text-muted-foreground mt-2 text-xs break-words whitespace-pre-wrap">
        <template v-for="(part, index) in bodyParts" :key="index">
          <button
            v-if="part.ticket && hosted"
            class="text-primary underline-offset-2 hover:underline"
            :title="`Open ticket ${part.ticket}`"
            @click="emit('openTicket', part.ticket)"
          >
            {{ part.text }}
          </button>
          <template v-else>{{ part.text }}</template>
        </template>
      </p>

      <dl class="mt-4 space-y-3">
        <div>
          <dt class="text-muted-foreground text-xs">Commit</dt>
          <dd class="flex items-start gap-1">
            <code class="text-xs break-all">{{ commit.id }}</code>
            <button
              class="text-muted-foreground hover:text-foreground shrink-0 rounded p-0.5"
              aria-label="Copy the commit id"
              title="Copy the commit id"
              @click="copyId"
            >
              <component :is="copied ? Check : Copy" class="size-3.5" />
            </button>
          </dd>
        </div>
        <div>
          <dt class="text-muted-foreground text-xs">Author</dt>
          <dd>{{ commit.author || "Unknown" }}</dd>
        </div>
        <div>
          <dt class="text-muted-foreground text-xs">Date</dt>
          <dd>{{ dateFormat.format(new Date(commit.time * 1000)) }}</dd>
        </div>
        <div>
          <dt class="text-muted-foreground text-xs">
            {{ commit.parents.length > 1 ? "Parents (merge)" : "Parent" }}
          </dt>
          <dd v-if="commit.parents.length" class="font-mono text-xs">
            <div v-for="parent in commit.parents" :key="parent">{{ parent.slice(0, 10) }}</div>
          </dd>
          <dd v-else class="text-muted-foreground">None (root commit)</dd>
        </div>
        <div v-if="commit.refs.length">
          <dt class="text-muted-foreground mb-1 text-xs">Refs</dt>
          <dd class="flex flex-wrap gap-1">
            <span
              v-for="reference in commit.refs"
              :key="reference.fullName"
              class="rounded border px-1.5 py-0.5 text-xs"
              :class="{ 'bg-primary text-primary-foreground border-transparent': reference.isHead }"
            >
              {{ reference.name }}
            </span>
          </dd>
        </div>
      </dl>

      <section class="mt-5 border-t pt-3" aria-label="Changed files">
        <h3 class="text-muted-foreground mb-2 flex items-center gap-2 text-xs font-medium">
          Changed files
          <span v-if="detail"
            >({{ detail.files.length }}{{ detail.filesTruncated ? "+" : "" }})</span
          >
          <Loader v-if="loading" class="size-3.5 animate-spin" />
          <span class="ml-auto flex items-center gap-1.5">
            <button
              v-if="filesView === 'tree' && detail?.files.length"
              class="text-muted-foreground hover:text-foreground rounded p-1"
              :aria-label="allFolded ? 'Expand all folders' : 'Collapse all folders'"
              :title="allFolded ? 'Expand all folders' : 'Collapse all folders'"
              @click="toggleAllFolded"
            >
              <component :is="allFolded ? UnfoldVertical : FoldVertical" class="size-3.5" />
            </button>
            <span
              class="inline-flex overflow-hidden rounded-md border"
              role="group"
              aria-label="Layout of the changed files"
            >
              <button
                v-for="option in [
                  { id: 'path', label: 'One path per file', icon: LayoutList },
                  { id: 'tree', label: 'Tree of folders', icon: ListTree },
                ] as const"
                :key="option.id"
                class="hover:bg-accent p-1"
                :class="
                  filesView === option.id ? 'bg-accent text-foreground' : 'text-muted-foreground'
                "
                :aria-pressed="filesView === option.id"
                :aria-label="option.label"
                :title="option.label"
                @click="setFilesView(option.id)"
              >
                <component :is="option.icon" class="size-3.5" />
              </button>
            </span>
          </span>
        </h3>
        <p v-if="error" class="text-destructive text-xs" role="alert">{{ error }}</p>
        <p v-else-if="detail && !detail.files.length" class="text-muted-foreground text-xs">
          No file changes (empty commit).
        </p>
        <ul v-if="detail" class="-mx-1">
          <template
            v-for="item in filesView === 'tree'
              ? fileTree
              : files.map((file) => ({ kind: 'file' as const, item: file, name: '', depth: 0 }))"
            :key="item.kind === 'folder' ? `d:${item.path}` : item.item.path"
          >
            <li
              v-if="item.kind === 'folder'"
              class="hover:bg-accent flex items-center gap-1 rounded py-1 pr-1"
              :style="{ paddingLeft: `${4 + item.depth * 14}px` }"
            >
              <button
                class="text-muted-foreground hover:text-foreground rounded p-0.5"
                :aria-expanded="!item.collapsed"
                :aria-label="`${item.collapsed ? 'Expand' : 'Collapse'} ${item.path}`"
                @click="toggleFolded(item.path)"
              >
                <component :is="item.collapsed ? ChevronRight : ChevronDown" class="size-3.5" />
              </button>
              <button
                class="min-w-0 flex-1 text-left text-xs font-semibold"
                @click="toggleFolded(item.path)"
              >
                <span class="block truncate" :data-tip="item.path">{{ item.name }}/</span>
              </button>
              <span class="text-muted-foreground font-mono text-[11px]">{{
                item.files.length
              }}</span>
            </li>
            <li v-else>
              <button
                class="hover:bg-accent flex w-full items-center gap-2 rounded px-1 py-1 text-left"
                :class="{ 'bg-accent': item.item.path === openPath }"
                :title="fileTitle(item.item)"
                :style="
                  filesView === 'tree'
                    ? { paddingLeft: `${4 + item.depth * 14 + 20}px` }
                    : undefined
                "
                @click="emit('openFile', item.item)"
                @contextmenu="openFileMenu(item.item.path, $event)"
              >
                <span
                  class="w-4 shrink-0 text-center text-xs font-bold"
                  :class="STATUS[item.item.status].classes"
                  :title="STATUS[item.item.status].label"
                >
                  {{ STATUS[item.item.status].letter }}
                </span>
                <span class="min-w-0 flex-1 truncate text-xs" :data-tip="fileTitle(item.item)">
                  <template v-if="filesView === 'tree'">{{ item.name }}</template>
                  <template v-else>
                    <span class="text-muted-foreground">{{ split(item.item.path).dir }}</span>{{
                      split(item.item.path).name
                    }}
                  </template>
                </span>
                <span v-if="item.item.binary" class="text-muted-foreground shrink-0 text-[10px]"
                  >bin</span
                >
                <span
                  v-else-if="item.item.additions !== null"
                  class="shrink-0 font-mono text-[10px] leading-none"
                >
                  <span class="text-status-added">+{{ item.item.additions }}</span>
                  <span class="text-status-deleted"> −{{ item.item.deletions }}</span>
                </span>
                <span
                  v-if="!item.item.binary && item.item.additions !== null"
                  class="flex shrink-0 gap-px"
                  aria-hidden="true"
                >
                  <i
                    v-for="(block, index) in diffBlocks(
                      item.item.additions,
                      item.item.deletions ?? 0,
                    )"
                    :key="index"
                    class="size-[7px] rounded-[2px]"
                    :class="{
                      'bg-status-added': block === 'added',
                      'bg-status-deleted': block === 'deleted',
                      'bg-muted-foreground/20': block === 'none',
                    }"
                  />
                </span>
              </button>
            </li>
          </template>
        </ul>
      </section>
    </template>
  </aside>
</template>
