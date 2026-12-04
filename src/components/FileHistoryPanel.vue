<script setup lang="ts">
import { Loader, X } from "@lucide/vue";
import { type RepoTab, useWorkspace } from "@/composables/useWorkspace";
import type { ChangeStatus, FileHistoryEntry } from "@/lib/api";
import { relativeTime } from "@/lib/blameRows";

const props = defineProps<{ tab: RepoTab }>();
const emit = defineEmits<{ close: []; openCommit: [id: string] }>();
const workspace = useWorkspace();

const STATUS: Record<ChangeStatus, string> = {
  added: "added",
  modified: "",
  deleted: "deleted",
  renamed: "renamed",
  copied: "copied",
  typeChanged: "type changed",
};

/** Shows the commit in the graph with the diff of the file as it was named then. */
function show(entry: FileHistoryEntry) {
  workspace.openFileAt(props.tab, entry);
  emit("openCommit", entry.id);
}
</script>

<template>
  <aside
    v-if="tab.fileHistory"
    class="bg-background absolute top-0 right-0 z-40 flex h-full w-[28rem] max-w-full flex-col border-l shadow-dialog"
    aria-label="History of a file"
  >
    <header class="flex items-center gap-2 border-b px-3 py-2">
      <div class="min-w-0 flex-1">
        <h2 class="text-sm font-semibold">File history</h2>
        <p class="text-muted-foreground truncate font-mono text-xs" :title="tab.fileHistory.path">
          {{ tab.fileHistory.path }}
        </p>
      </div>
      <Loader v-if="tab.fileHistory.loading" class="text-muted-foreground size-4 animate-spin" />
      <button
        class="text-muted-foreground hover:text-foreground rounded p-1"
        aria-label="Close the file history"
        @click="emit('close')"
      >
        <X class="size-4" />
      </button>
    </header>

    <p v-if="tab.fileHistory.error" class="text-destructive p-4 text-sm" role="alert">
      {{ tab.fileHistory.error }}
    </p>
    <p
      v-else-if="!tab.fileHistory.loading && tab.fileHistory.entries.length === 0"
      class="text-muted-foreground p-4 text-sm"
    >
      No commit changed this file yet.
    </p>
    <ul class="min-h-0 flex-1 overflow-y-auto">
      <li v-for="entry in tab.fileHistory.entries" :key="entry.id" class="border-b">
        <button
          class="hover:bg-accent block w-full px-3 py-2 text-left"
          :title="`Show ${entry.id.slice(0, 7)} with the diff of ${entry.path}`"
          @click="show(entry)"
        >
          <span class="block truncate text-xs font-medium">{{ entry.summary }}</span>
          <span class="text-muted-foreground block truncate text-xs">
            <code class="font-mono">{{ entry.id.slice(0, 7) }}</code>
            · {{ entry.author }} · {{ relativeTime(entry.time) }}
            <template v-if="STATUS[entry.status]">
              ·
              <span class="font-medium">{{ STATUS[entry.status] }}</span>
              <template v-if="entry.oldPath"> from {{ entry.oldPath }}</template>
            </template>
          </span>
        </button>
      </li>
    </ul>
    <p v-if="tab.fileHistory.truncated" class="text-muted-foreground border-t p-3 text-xs">
      Only the latest 500 commits are listed.
    </p>
  </aside>
</template>
