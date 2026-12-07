<script setup lang="ts">
import { X } from "@lucide/vue";
import { computed } from "vue";
import { Button } from "@/components/ui/button";
import { type RepoTab, useWorkspace } from "@/composables/useWorkspace";

const props = defineProps<{ tab: RepoTab }>();
const emit = defineEmits<{ close: [] }>();
const workspace = useWorkspace();

const entries = computed(() => props.tab.reflog);
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });

/**
 * `commit (amend): Add a file` is shown as the kind (`commit`), its step (`amend`) and the
 * detail (`Add a file`).
 */
function split(message: string): { kind: string; step: string; detail: string } {
  const colon = message.indexOf(":");
  const head = colon < 0 ? message : message.slice(0, colon);
  const detail = colon < 0 ? "" : message.slice(colon + 1).trim();
  const step = /^(.*?)\s*\((.*)\)$/.exec(head.trim());
  return step ? { kind: step[1], step: step[2], detail } : { kind: head.trim(), step: "", detail };
}

/** A color per kind of move, as the chip and the dot of the entry. */
const TONES: Record<string, { chip: string; dot: string }> = {
  commit: {
    chip: "bg-status-added/15 text-status-added",
    dot: "bg-status-added",
  },
  checkout: { chip: "bg-status-renamed/15 text-status-renamed", dot: "bg-status-renamed" },
  merge: { chip: "bg-lane-05/15 text-lane-05", dot: "bg-lane-05" },
  rebase: { chip: "bg-status-modified/15 text-status-modified", dot: "bg-status-modified" },
  reset: { chip: "bg-destructive/15 text-destructive", dot: "bg-destructive" },
  pull: { chip: "bg-lane-08/15 text-lane-08", dot: "bg-lane-08" },
};
const NEUTRAL = { chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" };
const toneOf = (kind: string) => TONES[kind.toLowerCase()] ?? NEUTRAL;
</script>

<template>
  <aside
    class="bg-background absolute top-0 right-0 z-40 flex h-full w-[28rem] max-w-full flex-col border-l shadow-dialog"
    aria-label="History of positions"
  >
    <header class="flex items-center gap-2 border-b px-3 py-2">
      <h2 class="text-sm font-semibold">History</h2>
      <span class="text-muted-foreground text-xs">where HEAD has been</span>
      <Button
        size="sm"
        variant="outline"
        class="ml-auto h-6 px-2 text-xs"
        :disabled="tab.busy || tab.readOnly || entries.length < 2"
        title="Take back the last operation that moved HEAD"
        @click="workspace.undoLast(tab)"
      >
        Undo last
      </Button>
      <button
        class="text-muted-foreground hover:text-foreground rounded p-1"
        aria-label="Close the history"
        @click="emit('close')"
      >
        <X class="size-4" />
      </button>
    </header>

    <p v-if="!entries.length" class="text-muted-foreground p-4 text-sm">
      Nothing yet. Every commit, checkout, merge, rebase or reset moves HEAD and is listed here, so
      you can go back to any earlier position.
    </p>
    <ul class="min-h-0 flex-1 overflow-y-auto py-1">
      <li
        v-for="(entry, index) in entries"
        :key="`${index}-${entry.id}`"
        class="group hover:bg-muted/50 relative grid grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-x-2.5 px-3 py-2"
        :class="{ 'bg-muted/40': entry.current }"
      >
        <!-- The timeline: a line from entry to entry, a dot on it -->
        <span
          class="bg-border absolute top-0 bottom-0 left-[1.1875rem] w-px"
          :class="{ 'top-4': index === 0, 'bottom-auto h-4': index === entries.length - 1 }"
          aria-hidden="true"
        />
        <span
          class="ring-background relative mt-1.5 size-2.5 justify-self-center rounded-full ring-4"
          :class="[toneOf(split(entry.message).kind).dot, entry.current ? 'size-3' : '']"
          aria-hidden="true"
        />
        <div class="min-w-0">
          <div class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span
              class="rounded px-1.5 py-px text-[11px] font-semibold"
              :class="toneOf(split(entry.message).kind).chip"
            >
              {{ split(entry.message).kind }}
            </span>
            <span v-if="split(entry.message).step" class="text-muted-foreground text-[11px]">
              {{ split(entry.message).step }}
            </span>
            <span class="text-muted-foreground ml-auto flex items-center gap-1.5 text-[11px]">
              <code class="font-mono">{{ entry.id.slice(0, 7) }}</code>
              <span aria-hidden="true">·</span>
              <time :datetime="new Date(entry.time * 1000).toISOString()">
                {{ dateFormat.format(new Date(entry.time * 1000)) }}
              </time>
            </span>
          </div>
          <p
            v-if="split(entry.message).detail"
            class="mt-0.5 line-clamp-2 text-[13px] break-words"
            :title="split(entry.message).detail"
          >
            {{ split(entry.message).detail }}
          </p>
        </div>
        <span
          v-if="entry.current"
          class="bg-primary text-primary-foreground rounded px-1.5 py-px text-[11px] font-semibold"
        >
          now
        </span>
        <Button
          v-else
          size="sm"
          variant="outline"
          class="h-6 px-2 text-xs opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
          :disabled="tab.busy || tab.readOnly"
          title="Move the branch back here (refused if it would overwrite your changes)"
          @click="workspace.restoreHead(tab, entry)"
        >
          Restore
        </Button>
      </li>
    </ul>
  </aside>
</template>
