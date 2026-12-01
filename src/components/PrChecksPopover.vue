<script setup lang="ts">
import {
  CircleCheck,
  CircleDot,
  CircleMinus,
  CircleSlash,
  CircleX,
  Clock,
  ExternalLink,
  LoaderCircle,
} from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { BranchPr, CheckState, PrCheck } from "@/lib/api";
import { checkDuration, checksSummary, sortChecks } from "@/lib/prChecks";
import { PR_COLORS } from "@/lib/prStatus";

const props = defineProps<{
  id: number;
  /** The pull request as listed, for its title; `undefined` when the list no longer has it. */
  pr: BranchPr | undefined;
  /** Where the badge was clicked, in the window. */
  x: number;
  y: number;
  load: () => Promise<PrCheck[]>;
}>();
const emit = defineEmits<{ open: []; close: [] }>();

const STATE = {
  failure: { icon: CircleX, color: PR_COLORS.red, label: "Failing" },
  pending: { icon: Clock, color: PR_COLORS.amber, label: "Running" },
  cancelled: { icon: CircleMinus, color: PR_COLORS.gray, label: "Cancelled" },
  neutral: { icon: CircleDot, color: PR_COLORS.gray, label: "Neutral" },
  success: { icon: CircleCheck, color: PR_COLORS.green, label: "Passed" },
  skipped: { icon: CircleSlash, color: PR_COLORS.gray, label: "Skipped" },
} satisfies Record<CheckState, { icon: unknown; color: string; label: string }>;

const root = ref<HTMLElement>();
const checks = ref<PrCheck[] | null>(null);
const error = ref("");
const now = ref(Date.now());
const size = ref({ width: 0, height: 0 });

const sorted = computed(() => (checks.value ? sortChecks(checks.value) : []));
const summary = computed(() => (checks.value ? checksSummary(checks.value) : ""));

/** Below and right of the click, kept inside the window. */
const position = computed(() => {
  const margin = 8;
  const left = Math.max(
    margin,
    Math.min(props.x + margin, window.innerWidth - size.value.width - margin),
  );
  const below = props.y + margin;
  const top =
    below + size.value.height + margin > window.innerHeight
      ? Math.max(margin, props.y - size.value.height - margin)
      : below;
  return { left: `${left}px`, top: `${top}px` };
});

let request = 0;
async function read() {
  const mine = ++request;
  checks.value = null;
  error.value = "";
  try {
    const result = await props.load();
    if (mine === request) checks.value = result;
  } catch (e) {
    if (mine === request) error.value = e instanceof Error ? e.message : String(e);
  }
}
watch(() => props.id, read, { immediate: true });

function onPointerDown(event: PointerEvent) {
  if (root.value && !root.value.contains(event.target as Node)) emit("close");
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") emit("close");
}

let observer: ResizeObserver | undefined;
let clock: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeydown);
  observer = new ResizeObserver(() => {
    const box = root.value?.getBoundingClientRect();
    if (box) size.value = { width: box.width, height: box.height };
  });
  if (root.value) observer.observe(root.value);
  // The running checks count their time.
  clock = setInterval(() => (now.value = Date.now()), 1000);
});
onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onPointerDown, true);
  document.removeEventListener("keydown", onKeydown);
  observer?.disconnect();
  clearInterval(clock);
});
</script>

<template>
  <div
    ref="root"
    role="dialog"
    :aria-label="`Checks of pull request ${id}`"
    class="bg-popover text-popover-foreground fixed z-50 flex max-h-[70vh] w-96 flex-col rounded-md border text-sm shadow-md"
    :style="position"
  >
    <header class="flex items-start gap-2 border-b px-3 py-2">
      <div class="min-w-0 flex-1">
        <p class="truncate font-medium" :title="pr?.title">
          <span class="text-muted-foreground">#{{ id }}</span> {{ pr?.title ?? "" }}
        </p>
        <p v-if="checks !== null" class="text-muted-foreground text-xs">
          {{ summary || "No checks" }}
        </p>
      </div>
      <button
        class="text-muted-foreground hover:text-foreground hover:bg-accent flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs"
        title="Open the pull request in the browser"
        @click="emit('open')"
      >
        <ExternalLink class="size-3.5" />
        Open pull request
      </button>
    </header>

    <div v-if="error" class="text-destructive px-3 py-2 text-xs">{{ error }}</div>
    <div
      v-else-if="checks === null"
      class="text-muted-foreground flex items-center gap-2 px-3 py-3 text-xs"
    >
      <LoaderCircle class="size-3.5 animate-spin" />
      Reading the checks…
    </div>
    <p v-else-if="!sorted.length" class="text-muted-foreground px-3 py-3 text-xs">
      No checks ran on the last commit.
    </p>
    <ul v-else class="min-h-0 overflow-y-auto py-1">
      <li
        v-for="(check, index) in sorted"
        :key="`${check.name}:${index}`"
        class="flex items-center gap-2 px-3 py-1"
      >
        <component
          :is="STATE[check.state].icon"
          class="size-4 shrink-0"
          :style="{ color: STATE[check.state].color }"
          :aria-label="STATE[check.state].label"
        />
        <span class="min-w-0 flex-1 truncate text-xs" :title="check.name">{{ check.name }}</span>
        <span
          v-if="check.required"
          class="bg-muted text-muted-foreground shrink-0 rounded px-1 text-[10px] leading-4"
          title="Must pass before the pull request can be merged"
        >
          Required
        </span>
        <span class="text-muted-foreground w-24 shrink-0 text-right text-xs tabular-nums">
          {{ checkDuration(check, now) }}
        </span>
      </li>
    </ul>
  </div>
</template>
