<script setup lang="ts">
import { CircleAlert, Plus, X } from "@lucide/vue";
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { Button } from "@/components/ui/button";
import type { TabEntry } from "@/composables/useWorkspace";
import { landingIndex } from "@/lib/tabOrder";

const props = defineProps<{ entries: readonly TabEntry[]; activeId: string | null }>();
const emit = defineEmits<{
  activate: [id: string];
  close: [id: string];
  new: [];
  /** Move the tab to this index of the tab bar. */
  reorder: [id: string, to: number];
  /** Fetch the remotes of the repository of this tab by hand. */
  fetch: [id: string];
}>();

const items = ref<HTMLElement[]>([]);

// ---------- drag and drop (pointer events: the HTML5 drag can be taken over by the window) ----------

/** How far the pointer must move before a press becomes a drag, so a click stays a click. */
const DRAG_THRESHOLD = 5;

const pressed = ref<{ id: string; index: number; x: number } | null>(null);
const dragging = ref<string | null>(null);
/** The gap the tab would be dropped in (0 is before the first tab). */
const dropAt = ref<number | null>(null);
let suppressClick = false;

function gapAt(clientX: number): number {
  const found = items.value.findIndex((el) => {
    const box = el.getBoundingClientRect();
    return clientX < box.left + box.width / 2;
  });
  return found === -1 ? props.entries.length : found;
}

function onPointerDown(id: string, index: number, event: PointerEvent) {
  if (event.button !== 0) return;
  // The close button and the fetch error keep their own click.
  if ((event.target as HTMLElement).closest("[data-close], [data-fetch-error]")) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  pressed.value = { id, index, x: event.clientX };
}

function onPointerMove(event: PointerEvent) {
  const press = pressed.value;
  if (!press) return;
  if (dragging.value === null && Math.abs(event.clientX - press.x) < DRAG_THRESHOLD) return;
  dragging.value = press.id;
  dropAt.value = gapAt(event.clientX);
}

function reset() {
  pressed.value = null;
  dragging.value = null;
  dropAt.value = null;
}

function onPointerUp() {
  const press = pressed.value;
  if (press && dragging.value !== null && dropAt.value !== null) {
    emit("reorder", press.id, landingIndex(press.index, dropAt.value));
    // The click that follows the drop is not a request to switch tabs.
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
  }
  reset();
}

function onClick(id: string) {
  if (suppressClick) return;
  emit("activate", id);
}

// ---------- the error of the automatic fetch, shown on click ----------

/** The tab whose fetch error is shown, and where (in the window). */
const fetchError = ref<{ id: string; message: string; x: number; y: number } | null>(null);
const fetchErrorBox = ref<HTMLElement>();

function toggleFetchError(id: string, message: string, event: Event) {
  if (fetchError.value?.id === id) {
    fetchError.value = null;
    return;
  }
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  // Below the icon, kept inside the window (the popup is 20rem wide).
  const width = 320;
  const x = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));
  fetchError.value = { id, message, x, y: box.bottom + 4 };
}

function fetchNow() {
  if (!fetchError.value) return;
  emit("fetch", fetchError.value.id);
  fetchError.value = null;
}

function onDocumentPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement;
  if (!fetchError.value || fetchErrorBox.value?.contains(target)) return;
  // A click on the icon itself toggles the popup.
  if (target.closest("[data-fetch-error]")) return;
  fetchError.value = null;
}
function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") fetchError.value = null;
}
onMounted(() => {
  document.addEventListener("pointerdown", onDocumentPointerDown, true);
  document.addEventListener("keydown", onDocumentKeydown);
});
onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onDocumentPointerDown, true);
  document.removeEventListener("keydown", onDocumentKeydown);
});

// ---------- keyboard: Alt+arrows move the focused tab ----------

async function onKeydown(id: string, index: number, event: KeyboardEvent) {
  if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
  event.preventDefault();
  emit("reorder", id, index + (event.key === "ArrowLeft" ? -1 : 1));
  // Moving the tab can drop the focus: put it back so the next press moves it again.
  await nextTick();
  items.value.find((el) => el.dataset.id === id)?.focus();
}
</script>

<template>
  <div class="bg-muted/40 flex items-stretch border-b">
    <div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" role="tablist">
      <button
        v-for="(entry, index) in entries"
        :key="entry.id"
        ref="items"
        role="tab"
        :data-id="entry.id"
        :aria-selected="entry.id === activeId"
        :aria-keyshortcuts="'Alt+ArrowLeft Alt+ArrowRight'"
        :title="'blank' in entry ? 'New tab' : entry.path"
        class="group relative flex max-w-52 min-w-28 touch-none items-center gap-2 border-r px-3 text-sm select-none"
        :class="[
          entry.id === activeId
            ? 'bg-background text-foreground'
            : 'text-muted-foreground hover:bg-background/60',
          { 'opacity-60': dragging === entry.id },
        ]"
        @pointerdown="onPointerDown(entry.id, index, $event)"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="reset"
        @click="onClick(entry.id)"
        @keydown="onKeydown(entry.id, index, $event)"
        @auxclick.middle.prevent="emit('close', entry.id)"
      >
        <span v-if="dropAt === index" class="bg-primary absolute inset-y-0 left-0 w-0.5" />
        <span
          v-if="dropAt === entries.length && index === entries.length - 1"
          class="bg-primary absolute inset-y-0 right-0 w-0.5"
        />
        <span class="truncate" :class="{ italic: 'blank' in entry }">{{ entry.name }}</span>
        <template v-if="!('blank' in entry)">
          <span
            v-if="entry.autoFetchError !== null"
            role="button"
            tabindex="0"
            data-fetch-error
            aria-label="The last automatic fetch failed: show why"
            :aria-expanded="fetchError?.id === entry.id"
            class="hover:bg-accent hover:text-foreground shrink-0 rounded p-0.5 text-amber-600 dark:text-amber-500"
            @click.stop="toggleFetchError(entry.id, entry.autoFetchError, $event)"
            @keydown.enter.stop.prevent="toggleFetchError(entry.id, entry.autoFetchError, $event)"
            @keydown.space.stop.prevent="toggleFetchError(entry.id, entry.autoFetchError, $event)"
          >
            <CircleAlert class="size-3.5" aria-hidden="true" />
          </span>
        </template>
        <span
          role="button"
          data-close
          :aria-label="`Close ${entry.name}`"
          class="hover:bg-accent ml-auto rounded p-0.5 opacity-60 group-hover:opacity-100"
          @click.stop="emit('close', entry.id)"
        >
          <X class="size-3.5" />
        </span>
      </button>
      <button
        class="text-muted-foreground hover:bg-background/60 hover:text-foreground px-3"
        aria-label="New tab"
        title="New tab"
        @click="emit('new')"
      >
        <Plus class="size-4" />
      </button>
    </div>
    <div
      v-if="fetchError"
      ref="fetchErrorBox"
      role="dialog"
      aria-label="Automatic fetch failed"
      class="bg-popover text-popover-foreground fixed z-50 w-80 space-y-2 rounded-md border p-3 text-sm shadow-md"
      :style="{ left: `${fetchError.x}px`, top: `${fetchError.y}px` }"
    >
      <p class="font-medium">The last automatic fetch failed</p>
      <pre
        class="bg-muted text-muted-foreground max-h-40 overflow-auto rounded p-2 font-mono text-xs whitespace-pre-wrap"
        >{{ fetchError.message }}</pre>
      <p class="text-muted-foreground text-xs">
        It never asks for a password or a passphrase: a fetch by hand can.
      </p>
      <div class="flex justify-end">
        <Button size="sm" @click="fetchNow">Fetch now</Button>
      </div>
    </div>
  </div>
</template>
