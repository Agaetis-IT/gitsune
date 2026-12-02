<script setup lang="ts">
import { ChevronDown, GripVertical } from "@lucide/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { type RepoTab, useWorkspace } from "@/composables/useWorkspace";
import type { TodoAction } from "@/lib/api";
import {
  ACTIONS,
  dropCount,
  foldTargets,
  isUntouched,
  moveRow,
  moveRowTo,
  previewOf,
  problem as listProblem,
  rowsOf,
  type TodoRow,
  toItems,
} from "@/lib/rebaseTodo";

const props = defineProps<{ tab: RepoTab }>();
const workspace = useWorkspace();

const dialog = computed(() => {
  const current = props.tab.dialog;
  return current?.type === "rebase" ? current : null;
});

const interactive = ref(false);
const autostash = ref(false);
const rows = ref<TodoRow[]>([]);

watch(dialog, (next) => {
  if (!next) return;
  interactive.value = next.interactive;
  autostash.value = false;
  rows.value = rowsOf(next.plan?.commits ?? []);
  menuFor.value = null;
  openMessages.value = new Set();
});

const plan = computed(() => dialog.value?.plan ?? null);
const busy = computed(() => props.tab.busy);
const dirty = computed(() => {
  const status = props.tab.status;
  return !!status && status.staged.length + status.unstaged.length > 0;
});
const problem = computed(() => (interactive.value ? listProblem(rows.value) : null));
const nothing = computed(() => plan.value !== null && plan.value.commits.length === 0);
const dropped = computed(() => dropCount(rows.value));

function setAction(index: number, action: TodoAction) {
  rows.value = rows.value.map((row, i) => (i === index ? { ...row, action } : row));
}
function setMessage(index: number, message: string) {
  rows.value = rows.value.map((row, i) => (i === index ? { ...row, message } : row));
}
/** `by` is on screen: -1 moves the row up, towards the newest commits. */
function move(index: number, by: number) {
  rows.value = moveRow(rows.value, index, -by);
}

/** The list is shown newest first, like the graph; git replays it oldest first. */
const shown = computed(() => rows.value.map((row, index) => ({ row, index })).reverse());
const targets = computed(() => foldTargets(rows.value));
const foldedInto = (id: string) => targets.value.filter((target) => target === id).length;
const blamed = computed(() => {
  const first = rows.value.find((row) => row.action !== "drop");
  return first && (first.action === "squash" || first.action === "fixup") ? first.id : null;
});

// ---------- the action menu of a row ----------

const menuFor = ref<number | null>(null);
const openMessages = ref(new Set<string>());

function chooseAction(index: number, action: TodoAction) {
  setAction(index, action);
  menuFor.value = null;
  void nextTick(() => items.value[rows.value.length - 1 - index]?.focus());
}
async function toggleMenu(index: number) {
  menuFor.value = menuFor.value === index ? null : index;
  if (menuFor.value === null) return;
  await nextTick();
  const menu =
    items.value[rows.value.length - 1 - index]?.querySelector<HTMLElement>("[role=menu]");
  (menu?.querySelector("[aria-checked=true]") as HTMLElement | null)?.focus();
}

/**
 * Closes the menu on a press outside of it. It can not rely on `focusout`: Safari and WebKit
 * (macOS) do not focus a button that is clicked, so pressing an item moves the focus to the row
 * around the menu and the menu would close before the click reaches the item.
 */
function onPressOutside(event: PointerEvent) {
  if (menuFor.value === null) return;
  const target = event.target as HTMLElement | null;
  if (!target?.closest("[role=menu], [aria-haspopup=menu]")) menuFor.value = null;
}
onMounted(() => document.addEventListener("pointerdown", onPressOutside, true));
onBeforeUnmount(() => document.removeEventListener("pointerdown", onPressOutside, true));

function onMenuKeydown(index: number, event: KeyboardEvent) {
  const buttons = [
    ...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[role=menuitemradio]"),
  ];
  const at = buttons.indexOf(document.activeElement as HTMLElement);
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  } else if (event.key === "Tab") {
    // Focus leaves the menu: close it and let the key move the focus on.
    menuFor.value = null;
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    menuFor.value = null;
    items.value[rows.value.length - 1 - index]?.focus();
  } else if (!event.metaKey && !event.ctrlKey && !event.altKey && KEYS[event.key]) {
    event.preventDefault();
    chooseAction(index, KEYS[event.key]);
  }
}
function showMessage(id: string) {
  openMessages.value = new Set(openMessages.value).add(id);
}

const preview = computed(() => previewOf(rows.value));

// ---------- drag and drop ----------

const items = ref<HTMLElement[]>([]);
const dragging = ref<number | null>(null);
/** The gap the row would be dropped in, counted on screen (0 is above the first row). */
const dropAt = ref<number | null>(null);

function gapAt(clientY: number): number {
  const found = items.value.findIndex((el) => {
    const box = el.getBoundingClientRect();
    return clientY < box.top + box.height / 2;
  });
  return found === -1 ? rows.value.length : found;
}

function startDrag(index: number, event: PointerEvent) {
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  dragging.value = index;
  dropAt.value = index;
}
function dragOver(event: PointerEvent) {
  if (dragging.value !== null) dropAt.value = gapAt(event.clientY);
}
function endDrag(event: PointerEvent) {
  if (dragging.value === null) return;
  const from = dragging.value;
  // The list is shown reversed: a gap on screen counts from the end of the replay order.
  const to = event.type === "pointerup" ? rows.value.length - gapAt(event.clientY) : from;
  rows.value = moveRowTo(rows.value, from, to);
  dragging.value = null;
  dropAt.value = null;
}

// ---------- keyboard: a letter sets the action of the focused row, Alt+arrows move it ----------

const KEYS: Record<string, TodoAction> = {
  p: "pick",
  r: "reword",
  e: "edit",
  s: "squash",
  f: "fixup",
  d: "drop",
};

function onRowKeydown(index: number, event: KeyboardEvent) {
  // Typing in the message field or using the selector keeps its own keys.
  if (event.target !== event.currentTarget) return;
  if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    event.preventDefault();
    const moved = rows.value[index].id;
    move(index, event.key === "ArrowUp" ? -1 : 1);
    void nextTick(() =>
      items.value[rows.value.length - 1 - rows.value.findIndex((r) => r.id === moved)]?.focus(),
    );
    return;
  }
  const action = event.metaKey || event.ctrlKey || event.altKey ? undefined : KEYS[event.key];
  if (action) {
    event.preventDefault();
    setAction(index, action);
  }
}

function close() {
  workspace.closeDialog(props.tab);
}

function submit() {
  const d = dialog.value;
  if (!d || busy.value || problem.value) return;
  // An interactive list that changes nothing is the same as a plain rebase.
  const plain = !interactive.value || (plan.value && isUntouched(rows.value, plan.value.commits));
  void workspace.rebase(props.tab, d.onto, plain ? null : toItems(rows.value), autostash.value);
}

/** Colors of the action pills; drop and the folds stand out, pick stays quiet. */
const PILL: Record<TodoAction, string> = {
  pick: "text-muted-foreground border-border",
  reword: "text-sky-600 border-sky-500/40 bg-sky-500/10 dark:text-sky-400",
  edit: "text-amber-600 border-amber-500/40 bg-amber-500/10 dark:text-amber-400",
  squash: "text-purple-600 border-purple-500/40 bg-purple-500/10 dark:text-purple-400",
  fixup: "text-teal-600 border-teal-500/40 bg-teal-500/10 dark:text-teal-400",
  drop: "text-red-600 border-red-500/40 bg-red-500/10 dark:text-red-400",
};
const DOT: Record<TodoAction, string> = {
  pick: "bg-muted-foreground",
  reword: "bg-sky-500",
  edit: "bg-amber-500",
  squash: "bg-purple-500",
  fixup: "bg-teal-500",
  drop: "bg-red-500",
};
const label = (action: TodoAction) => ACTIONS.find((a) => a.action === action)?.label ?? action;
const KEY_OF = Object.fromEntries(Object.entries(KEYS).map(([key, action]) => [action, key]));
</script>

<template>
  <Dialog :open="dialog !== null" @update:open="(value) => !value && close()">
    <DialogContent v-if="dialog" class="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
      <form class="space-y-4" @submit.prevent="submit">
        <DialogHeader>
          <DialogTitle>
            Rebase {{ tab.headBranch ?? "HEAD" }} onto
            {{ dialog.onto.length === 40 ? dialog.onto.slice(0, 7) : dialog.onto }}
          </DialogTitle>
          <DialogDescription v-if="nothing">
            There is nothing to replay: this branch is already on top of the target.
          </DialogDescription>
          <DialogDescription v-else-if="plan">
            {{ plan.commits.length }} commit{{ plan.commits.length === 1 ? "" : "s" }} will be
            replayed on top of the target. Their ids change.
          </DialogDescription>
          <DialogDescription v-else>
            The current branch is replayed on top of the target.
          </DialogDescription>
        </DialogHeader>

        <p v-if="plan && plan.pushed > 0" class="text-destructive text-sm" role="alert">
          {{ plan.pushed }} of these commits are already on the remote: after rewriting them you
          will have to push with <code>--force-with-lease</code>.
        </p>
        <p v-if="plan && plan.merges > 0" class="text-sm" role="note">
          {{ plan.merges }} merge commit{{ plan.merges === 1 ? "" : "s" }} in this range will be
          flattened: the commits they brought are replayed in order.
        </p>

        <label class="flex items-center gap-2 text-sm">
          <input v-model="interactive" type="checkbox" :disabled="nothing || !plan" />
          Edit the list of commits first
        </label>

        <section v-if="interactive && plan" aria-label="Commits to replay">
          <div class="text-muted-foreground mb-1 flex justify-between px-1 text-xs">
            <span>
              <strong class="text-foreground tabular-nums">{{ rows.length }}</strong>
              commit{{ rows.length === 1 ? "" : "s" }} →
              <strong class="text-foreground tabular-nums">{{ preview.length }}</strong>
              · newest first, like the graph
            </span>
            <span>Click an action or press P R E S F D</span>
          </div>
          <ol class="space-y-0.5 rounded-lg border p-1.5">
            <li
              v-for="({ row, index }, k) in shown"
              :key="row.id"
              :ref="
                (el) => {
                  if (el) items[k] = el as HTMLElement;
                }
              "
              tabindex="0"
              class="focus-visible:bg-muted hover:bg-muted/60 relative grid grid-cols-[1.25rem_auto_4.5rem_1fr_auto] items-center gap-2.5 rounded-md py-1.5 pr-2 pl-2 outline-none"
              :class="{
                'opacity-40': dragging === index,
                'ps-9': targets[index] !== null,
                'shadow-[inset_3px_0_0_var(--color-destructive)]': blamed === row.id,
                'border-t-primary border-t-2': dropAt === k && dragging !== null,
                'border-b-primary border-b-2':
                  dropAt === rows.length && k === rows.length - 1 && dragging !== null,
              }"
              @keydown="onRowKeydown(index, $event)"
            >
              <span
                v-if="targets[index] !== null"
                class="border-muted-foreground/50 pointer-events-none absolute top-1/2 -bottom-2 left-5 w-3 rounded-tl-md border-t-2 border-l-2"
                aria-hidden="true"
              />
              <button
                type="button"
                class="text-muted-foreground hover:text-foreground cursor-grab touch-none rounded"
                :aria-label="`Drag ${row.summary}`"
                title="Drag to reorder (or focus the row and press Alt+Up or Alt+Down)"
                @pointerdown.prevent="startDrag(index, $event)"
                @pointermove="dragOver"
                @pointerup="endDrag"
                @pointercancel="endDrag"
              >
                <GripVertical class="size-4" />
              </button>
              <div class="relative">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-full border py-0.5 pr-1.5 pl-2.5 text-xs font-semibold"
                  :class="PILL[row.action]"
                  aria-haspopup="menu"
                  :aria-expanded="menuFor === index"
                  :aria-label="`Action for ${row.summary}: ${label(row.action)}`"
                  @click.stop="toggleMenu(index)"
                >
                  {{ label(row.action) }}
                  <ChevronDown class="size-3 opacity-60" />
                </button>
                <div
                  v-if="menuFor === index"
                  role="menu"
                  class="bg-popover text-popover-foreground absolute left-0 z-20 w-[26rem] rounded-lg border p-1 shadow-lg"
                  :class="k >= 3 && rows.length > 4 ? 'bottom-full mb-1' : 'top-full mt-1'"
                  @keydown="onMenuKeydown(index, $event)"
                >
                  <button
                    v-for="a in ACTIONS"
                    :key="a.action"
                    type="button"
                    role="menuitemradio"
                    :aria-checked="row.action === a.action"
                    class="hover:bg-muted focus-visible:bg-muted grid w-full grid-cols-[0.625rem_4rem_1fr_auto] items-center gap-2 rounded px-2 py-1.5 text-left text-sm outline-none"
                    @click="chooseAction(index, a.action)"
                  >
                    <span class="size-2.5 rounded-full" :class="DOT[a.action]" />
                    <span :class="{ 'font-semibold': row.action === a.action }">{{ a.label }}</span>
                    <span class="text-muted-foreground truncate text-xs">{{ a.help }}</span>
                    <kbd class="text-muted-foreground rounded border px-1 text-[10px] uppercase">{{
                      KEY_OF[a.action]
                    }}</kbd>
                  </button>
                </div>
              </div>
              <code class="text-muted-foreground text-xs">{{ row.id.slice(0, 7) }}</code>
              <div class="min-w-0">
                <Input
                  v-if="row.action === 'reword'"
                  :model-value="row.message"
                  class="h-7 text-sm"
                  :placeholder="row.summary"
                  :aria-label="`New message for ${row.summary}`"
                  @update:model-value="(value) => setMessage(index, String(value))"
                />
                <template v-else>
                  <div
                    class="truncate"
                    :class="[
                      row.action === 'drop' ? 'text-muted-foreground line-through' : '',
                      targets[index] !== null ? 'text-muted-foreground text-[13px]' : '',
                    ]"
                    :title="row.summary"
                  >
                    {{ row.summary }}
                  </div>
                  <template v-if="row.action === 'squash'">
                    <Input
                      v-if="row.message || openMessages.has(row.id)"
                      :model-value="row.message"
                      class="mt-1 h-7 text-sm"
                      placeholder="Combined message (empty: keep both)"
                      :aria-label="`Combined message for ${row.summary}`"
                      @update:model-value="(value) => setMessage(index, String(value))"
                    />
                    <button
                      v-else
                      type="button"
                      class="text-xs text-purple-600 hover:underline dark:text-purple-400"
                      @click="showMessage(row.id)"
                    >
                      Write a combined message
                    </button>
                  </template>
                </template>
                <div
                  v-if="row.action === 'reword'"
                  class="text-muted-foreground mt-0.5 truncate text-xs"
                >
                  was: {{ row.summary }}
                </div>
                <div v-else-if="row.action === 'fixup'" class="text-muted-foreground text-xs">
                  message dropped
                </div>
              </div>
              <div class="text-muted-foreground flex items-center gap-1.5 text-xs">
                <span v-if="foldedInto(row.id) > 0" class="rounded border px-1">
                  +{{ foldedInto(row.id) }} folded
                </span>
                <span v-if="row.action === 'edit'" class="rounded border px-1">stops here</span>
              </div>
            </li>
          </ol>
        </section>

        <p v-if="problem" class="text-destructive text-sm" role="alert">{{ problem }}</p>
        <p v-else-if="interactive && dropped > 0" class="text-sm" role="note">
          {{ dropped }} commit{{ dropped === 1 ? "" : "s" }} and their changes will be left out.
        </p>

        <label class="flex items-center gap-2 text-sm">
          <input v-model="autostash" type="checkbox" />
          Stash my changes while rebasing{{ dirty ? " (you have some)" : "" }}
        </label>
        <p class="text-muted-foreground text-xs">
          If a commit conflicts, the rebase stops and you resolve it from the banner: continue, skip
          that commit, or abort and go back.
        </p>

        <DialogFooter class="bg-popover sticky -bottom-4 z-10 -mx-4 -mb-4 border-t p-4">
          <Button type="button" variant="outline" @click="close">Cancel</Button>
          <Button type="submit" :disabled="busy || nothing || !!problem">Rebase</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
