<script setup lang="ts">
import { ChevronDown, ChevronUp, X } from "@lucide/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { type RepoTab, useWorkspace } from "@/composables/useWorkspace";
import type { ConflictFile } from "@/lib/api";
import { blockHighlighterFor } from "@/lib/highlight";
import {
  type Choice,
  compose,
  conflictsOf,
  displayLines,
  hasMarkers,
  isTrivial,
  parseConflicts,
  resultLineOf,
  sidesOf,
  type Segment,
  toggleSide,
  unresolvedCount,
} from "@/lib/conflicts";

const props = defineProps<{ tab: RepoTab }>();
const workspace = useWorkspace();

const CODES: Record<string, string> = {
  UU: "changed on both sides",
  AA: "added on both sides",
  DD: "deleted on both sides",
  AU: "added by us",
  UA: "added by them",
  DU: "deleted by us, changed by them",
  UD: "changed by us, deleted by them",
};

const files = computed(() => props.tab.status?.conflicted ?? []);
const path = computed(() => props.tab.resolverPath ?? "");

const file = ref<ConflictFile | null>(null);
const loading = ref(false);
const error = ref("");
const segments = ref<Segment[]>([]);
const choices = ref<Record<number, Choice>>({});
/** What the user typed in the result; `null` while the result follows the choices. */
const manual = ref<string | null>(null);

const blocks = computed(() => conflictsOf(segments.value));
/**
 * Highlighted HTML of the text of the file: `x<position>` for plain text, `o<id>` and `t<id>`
 * for the two sides of a conflict. A key that is missing is shown as plain text.
 */
const html = ref<ReadonlyMap<string, string>>(new Map());
const cellHtml = (side: "ours" | "theirs", id: number) =>
  html.value.get(`${side === "ours" ? "o" : "t"}${id}`);
const result = computed(() => manual.value ?? compose(segments.value, choices.value));
const unresolved = computed(() => unresolvedCount(segments.value, choices.value));
const stillMarked = computed(() => hasMarkers(result.value));
const sideOnly = computed(
  () => !!file.value && (file.value.chooseSideOnly || blocks.value.length === 0),
);
const busy = computed(() => props.tab.busy || props.tab.readOnly);

/** Whether conflicts that differ only by white space are settled for the user (ours). */
const autoResolve = ref(false);
/** The blocks `autoResolve` settled, so turning it off takes back only those. */
const autoIds = ref<ReadonlySet<number>>(new Set());
const trivialIds = computed(() => blocks.value.filter(isTrivial).map((b) => b.id));

/** The conflict being looked at (position among the blocks of the file). */
const current = ref(0);
/** Conflicts whose common ancestor is shown. */
const shownBase = ref<ReadonlySet<number>>(new Set());
const cells = new Map<number, HTMLElement>();
const resultBox = ref<HTMLElement>();

function setCell(id: number, el: unknown) {
  if (el instanceof HTMLElement) cells.set(id, el);
  else cells.delete(id);
}

function toggleBase(id: number) {
  const next = new Set(shownBase.value);
  if (!next.delete(id)) next.add(id);
  shownBase.value = next;
}

/** The file after this one in the list, where "next" goes when the last conflict is done. */
const nextFile = computed(() => {
  const at = files.value.findIndex((entry) => entry.path === path.value);
  return at === -1 ? null : (files.value[at + 1]?.path ?? null);
});

/** Scrolls the result to the conflict, unless the user wrote the result by hand. */
function followInResult() {
  const block = blocks.value[current.value];
  if (!block || manual.value !== null) return;
  const line = resultLineOf(segments.value, choices.value, block.id);
  const box = resultBox.value?.querySelector("textarea");
  // 16px is the line height of the text of the result.
  if (box && line !== null) box.scrollTop = Math.max(0, line * 16 - 32);
}

async function reveal() {
  await nextTick();
  const block = blocks.value[current.value];
  cells.get(block?.id ?? -1)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  followInResult();
}

/** Goes to a conflict; past the last one it goes to the next file, if there is one. */
function goTo(index: number) {
  if (index < 0) return;
  if (index >= blocks.value.length) {
    if (nextFile.value) workspace.openResolver(props.tab, nextFile.value);
    return;
  }
  current.value = index;
  void reveal();
}

function onKeydown(event: KeyboardEvent) {
  if (!file.value || sideOnly.value || blocks.value.length === 0) return;
  const target = event.target as HTMLElement | null;
  // Typing in the result, a field or a selector keeps its own keys.
  if (target?.closest("textarea, input, select, [contenteditable='true']")) return;
  if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    event.preventDefault();
    goTo(current.value + (event.key === "ArrowUp" ? -1 : 1));
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const keyed = KEY_CHOICES[event.key];
  const block = blocks.value[current.value];
  if (keyed !== undefined && block) {
    event.preventDefault();
    choose(block.id, keyed.choice);
  }
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));

/** Colors both sides of the file, each read as a whole so tokens spanning lines hold. */
async function colorize(target: string, parts: Segment[], mine: number) {
  const highlight = await blockHighlighterFor(target);
  if (!highlight || mine !== request) return;
  const next = new Map<string, string>();
  for (const side of ["ours", "theirs"] as const) {
    const pieces = parts.map((part) => displayLines(part.type === "text" ? part.text : part[side]));
    const lines = highlight(pieces.flat());
    let at = 0;
    parts.forEach((part, i) => {
      const own = lines.slice(at, at + pieces[i].length).join("\n");
      at += pieces[i].length;
      if (part.type === "conflict") next.set(`${side === "ours" ? "o" : "t"}${part.id}`, own);
      else if (side === "ours") next.set(`x${i}`, own);
    });
  }
  html.value = next;
}

let request = 0;
async function load(target: string) {
  const mine = ++request;
  file.value = null;
  error.value = "";
  segments.value = [];
  choices.value = {};
  manual.value = null;
  current.value = 0;
  shownBase.value = new Set();
  autoIds.value = new Set();
  html.value = new Map();
  if (!target) return;
  loading.value = true;
  try {
    const loaded = await workspace.conflictFile(props.tab, target);
    if (mine !== request) return;
    file.value = loaded;
    segments.value = parseConflicts(loaded.worktree ?? "");
    applyAuto();
    void colorize(target, segments.value, mine);
    void reveal();
  } catch (e) {
    if (mine === request) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (mine === request) loading.value = false;
  }
}

watch(
  () => [props.tab.resolverPath, files.value.map((f) => f.path).join("\n")],
  () => {
    if (props.tab.resolverPath === "" && files.value.length > 0) {
      workspace.openResolver(props.tab);
      return;
    }
    if (props.tab.resolverPath !== null && files.value.length === 0) {
      workspace.closeResolver(props.tab);
      return;
    }
    const current = props.tab.resolverPath ?? "";
    if (current !== file.value?.path) void load(current);
  },
  { immediate: true },
);

function choose(id: number, choice: Choice) {
  if (autoIds.value.has(id)) {
    const rest = new Set(autoIds.value);
    rest.delete(id);
    autoIds.value = rest;
  }
  choices.value = { ...choices.value, [id]: choice };
  manual.value = null;
}

/** Ticks or unticks one side of a block; keeping both puts ours first. */
function tick(id: number, side: "ours" | "theirs", keep: boolean) {
  current.value = Math.max(
    0,
    blocks.value.findIndex((b) => b.id === id),
  );
  choose(id, toggleSide(choices.value[id] ?? null, side, keep));
}

/** Settles the trivial blocks with ours while the option is on, and gives them back when off. */
function applyAuto() {
  const next = { ...choices.value };
  if (autoResolve.value) {
    const taken = new Set(autoIds.value);
    for (const id of trivialIds.value) {
      if ((next[id] ?? null) === null) {
        next[id] = "ours";
        taken.add(id);
      }
    }
    autoIds.value = taken;
  } else {
    for (const id of autoIds.value) if (next[id] === "ours") delete next[id];
    autoIds.value = new Set();
  }
  choices.value = next;
  manual.value = null;
}

function markResolved() {
  if (!file.value || stillMarked.value) return;
  void workspace.resolveFile(props.tab, file.value.path, result.value);
}

/** Keys for the choices: 1 ours, 2 theirs, 3 both, 4 both with theirs first, 0 takes it back. */
const KEY_CHOICES: Record<string, { choice: Choice }> = {
  "1": { choice: "ours" },
  "2": { choice: "theirs" },
  "3": { choice: "both" },
  "4": { choice: "bothReversed" },
  "0": { choice: null },
};

/** Names the two columns: the branch a side comes from, when git wrote it. */
const oursName = computed(() => blocks.value[0]?.oursLabel || "ours");
const theirsName = computed(() => blocks.value[0]?.theirsLabel || "theirs");
const decidedCount = computed(() => blocks.value.length - unresolved.value);
</script>

<template>
  <div class="bg-background flex" aria-label="Conflict resolver">
    <aside class="w-56 shrink-0 overflow-y-auto border-r text-sm">
      <h2 class="px-3 py-2 font-medium">Conflicted files ({{ files.length }})</h2>
      <ul>
        <li v-for="entry in files" :key="entry.path">
          <button
            class="hover:bg-accent w-full px-3 py-1.5 text-left"
            :class="{ 'bg-accent': entry.path === path }"
            :title="CODES[entry.code] ?? entry.code"
            @click="workspace.openResolver(tab, entry.path)"
          >
            <span class="block truncate">{{ entry.path }}</span>
            <span class="text-muted-foreground block text-xs">
              {{ CODES[entry.code] ?? entry.code }}
            </span>
          </button>
        </li>
      </ul>
    </aside>

    <section class="flex min-w-0 flex-1 flex-col">
      <header class="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-sm">
        <strong class="min-w-0 flex-1 truncate">{{ file?.path ?? path }}</strong>
        <template v-if="file && !sideOnly">
          <label
            class="flex cursor-pointer items-center gap-1.5 text-xs"
            :class="{ 'opacity-50': trivialIds.length === 0 }"
            title="Settle with ours the conflicts that differ only by white space"
          >
            <input
              v-model="autoResolve"
              type="checkbox"
              class="accent-primary size-3.5"
              :disabled="trivialIds.length === 0"
              @change="applyAuto"
            />
            Auto-resolve trivial conflicts
          </label>
          <span
            class="rounded-full border px-2 py-0.5 text-xs tabular-nums"
            :class="
              unresolved > 0
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            "
          >
            {{ unresolved > 0 ? `${unresolved} of ${blocks.length} left` : "all decided" }}
          </span>
          <span class="flex items-center">
            <Button
              size="icon-sm"
              variant="ghost"
              :disabled="current === 0"
              aria-label="Previous conflict"
              title="Previous conflict (Alt+Up)"
              @click="goTo(current - 1)"
            >
              <ChevronUp class="size-4" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              :disabled="current === blocks.length - 1 && !nextFile"
              aria-label="Next conflict"
              title="Next conflict (Alt+Down)"
              @click="goTo(current + 1)"
            >
              <ChevronDown class="size-4" />
            </Button>
          </span>
        </template>
        <Button
          size="sm"
          variant="outline"
          :disabled="!file || busy"
          @click="workspace.resolveSide(tab, path, 'ours')"
        >
          Take ours
        </Button>
        <Button
          size="sm"
          variant="outline"
          :disabled="!file || busy"
          @click="workspace.resolveSide(tab, path, 'theirs')"
        >
          Take theirs
        </Button>
        <Button
          v-if="file && !sideOnly"
          size="sm"
          :disabled="stillMarked || busy"
          @click="markResolved"
        >
          Mark as resolved
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Back to the graph"
          @click="workspace.closeResolver(tab)"
        >
          <X class="size-4" />
        </Button>
      </header>

      <p v-if="loading" class="text-muted-foreground p-4 text-sm">Reading the file…</p>
      <p v-else-if="error" class="text-destructive p-4 text-sm" role="alert">{{ error }}</p>

      <!-- Only a side can be chosen -->
      <div v-else-if="file && sideOnly" class="space-y-3 p-4 text-sm">
        <p>
          {{ CODES[file.code] ?? file.code }}.
          <template v-if="file.chooseSideOnly">
            This file is binary or too large to edit here: choose which version to keep.
          </template>
          <template v-else>
            There are no conflict markers to edit: keep one side, or the file as it is now.
          </template>
        </p>
        <p class="text-muted-foreground text-xs">
          “Ours” is the branch you are on, “theirs” is what is being merged in. A side that deleted
          the file deletes it.
        </p>
        <Button
          v-if="!file.chooseSideOnly && file.worktree !== null && !hasMarkers(file.worktree)"
          size="sm"
          :disabled="busy"
          @click="workspace.resolveFile(tab, file.path, file.worktree ?? '')"
        >
          Keep the file as it is
        </Button>
      </div>

      <!-- Blocks and output -->
      <template v-else-if="file">
        <!-- Ours and theirs side by side: one scroll, so their blocks stay level -->
        <div class="min-h-0 flex-1 overflow-y-auto">
          <div class="bg-background sticky top-0 z-10 grid grid-cols-2 divide-x border-b text-xs">
            <div class="flex items-center gap-2 px-3 py-1.5">
              <span class="size-2 shrink-0 rounded-full bg-sky-500" />
              <strong class="truncate">{{ oursName }}</strong>
              <span class="text-muted-foreground">Ours</span>
            </div>
            <div class="flex items-center gap-2 px-3 py-1.5">
              <span class="size-2 shrink-0 rounded-full bg-violet-500" />
              <strong class="truncate">{{ theirsName }}</strong>
              <span class="text-muted-foreground">Theirs</span>
            </div>
          </div>
          <div class="grid grid-cols-2 divide-x font-mono text-xs">
            <template
              v-for="(segment, at) in segments"
              :key="segment.type === 'text' ? `t${at}` : `c${segment.id}`"
            >
              <template v-if="segment.type === 'text'">
                <template v-for="column in 2" :key="column">
                  <!-- highlight.js escapes the text itself: see highlight.ts -->
                  <!-- eslint-disable vue/no-v-html -->
                  <pre
                    v-if="html.has(`x${at}`)"
                    class="text-muted-foreground overflow-x-auto px-2"
                    v-html="html.get(`x${at}`)"
                  />
                  <!-- eslint-enable vue/no-v-html -->
                  <pre v-else class="text-muted-foreground overflow-x-auto px-2">{{
                    segment.text
                  }}</pre>
                </template>
              </template>
              <template v-else>
                <div
                  v-for="side in ['ours', 'theirs'] as const"
                  :key="side"
                  :ref="(el) => side === 'ours' && setCell(segment.id, el)"
                  class="border-y px-2 py-1"
                  :class="[
                    sidesOf(choices[segment.id] ?? null)[side]
                      ? side === 'ours'
                        ? 'bg-sky-500/15'
                        : 'bg-violet-500/15'
                      : (choices[segment.id] ?? null) === null
                        ? 'bg-amber-500/10'
                        : 'opacity-50',
                    blocks[current]?.id === segment.id ? 'ring-primary ring-2 ring-inset' : '',
                  ]"
                  @click="current = blocks.findIndex((b) => b.id === segment.id)"
                >
                  <div class="text-muted-foreground flex items-center gap-2 font-sans">
                    <label class="text-foreground flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        class="accent-primary size-3.5"
                        :checked="sidesOf(choices[segment.id] ?? null)[side]"
                        :aria-label="`Keep ${side === 'ours' ? oursName : theirsName}, conflict ${segment.id + 1}`"
                        @change="
                          tick(segment.id, side, ($event.target as HTMLInputElement).checked)
                        "
                      />
                      Keep {{ side }}
                    </label>
                    <span class="ml-auto">Conflict {{ segment.id + 1 }}</span>
                    <span v-if="autoIds.has(segment.id)" class="italic">auto</span>
                    <button
                      v-if="side === 'ours' && segment.base !== null"
                      class="hover:text-foreground underline"
                      @click.stop="toggleBase(segment.id)"
                    >
                      {{ shownBase.has(segment.id) ? "Hide base" : "Show base" }}
                    </button>
                  </div>
                  <!-- eslint-disable vue/no-v-html -->
                  <pre
                    v-if="cellHtml(side, segment.id)"
                    class="overflow-x-auto"
                    v-html="cellHtml(side, segment.id)"
                  />
                  <!-- eslint-enable vue/no-v-html -->
                  <pre v-else class="overflow-x-auto">{{ segment[side] || "(nothing)" }}</pre>
                </div>
                <div
                  v-if="segment.base !== null && shownBase.has(segment.id)"
                  class="bg-muted/40 col-span-2 border-b px-2 py-1"
                >
                  <div class="text-muted-foreground font-sans">Common ancestor</div>
                  <pre class="overflow-x-auto">{{ segment.base || "(nothing)" }}</pre>
                </div>
              </template>
            </template>
          </div>
        </div>

        <div class="flex h-2/5 min-h-40 flex-col border-t-2">
          <div class="flex items-center gap-2 px-3 py-1 text-xs">
            <strong>Output</strong>
            <span class="text-muted-foreground">
              {{ decidedCount }} of {{ blocks.length }} conflicts decided
            </span>
            <span v-if="manual !== null" class="text-muted-foreground">(edited by hand)</span>
            <span v-if="stillMarked" class="text-destructive ml-auto" role="alert">
              {{
                unresolved > 0
                  ? `${unresolved} conflict${unresolved === 1 ? "" : "s"} left to decide`
                  : "conflict markers remain in the text"
              }}
            </span>
          </div>
          <div ref="resultBox" class="flex min-h-0 flex-1 flex-col">
            <Textarea
              :model-value="result"
              class="min-h-0 flex-1 resize-none rounded-none border-0 border-t font-mono text-xs"
              aria-label="Output"
              spellcheck="false"
              @update:model-value="(value) => (manual = String(value))"
            />
          </div>
        </div>
      </template>
    </section>
  </div>
</template>
