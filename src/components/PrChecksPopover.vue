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
  MessageSquare,
} from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { BranchPr, CheckState, PrDetails, ReviewerState } from "@/lib/api";
import {
  checkDuration,
  checksSummary,
  reviewersSummary,
  sortChecks,
  sortReviewers,
} from "@/lib/prChecks";
import { PR_COLORS } from "@/lib/prStatus";

const props = defineProps<{
  id: number;
  /** The pull request as listed, for its title; `undefined` when the list no longer has it. */
  pr: BranchPr | undefined;
  /** Where the badge was clicked, in the window. */
  x: number;
  y: number;
  load: () => Promise<PrDetails>;
}>();
const emit = defineEmits<{ open: []; close: [] }>();

type Look = { icon: unknown; color: string; label: string };

const CHECK = {
  failure: { icon: CircleX, color: PR_COLORS.red, label: "Failing" },
  pending: { icon: Clock, color: PR_COLORS.amber, label: "Running" },
  cancelled: { icon: CircleMinus, color: PR_COLORS.gray, label: "Cancelled" },
  neutral: { icon: CircleDot, color: PR_COLORS.gray, label: "Neutral" },
  success: { icon: CircleCheck, color: PR_COLORS.green, label: "Passed" },
  skipped: { icon: CircleSlash, color: PR_COLORS.gray, label: "Skipped" },
} satisfies Record<CheckState, Look>;

const REVIEWER = {
  rejected: { icon: CircleX, color: PR_COLORS.red, label: "Rejected" },
  changesRequested: { icon: CircleX, color: PR_COLORS.amber, label: "Changes requested" },
  waitingForAuthor: { icon: Clock, color: PR_COLORS.amber, label: "Waiting for author" },
  pending: { icon: CircleDot, color: PR_COLORS.gray, label: "No vote yet" },
  commented: { icon: MessageSquare, color: PR_COLORS.blue, label: "Commented" },
  approvedWithSuggestions: {
    icon: CircleCheck,
    color: PR_COLORS.green,
    label: "Approved with suggestions",
  },
  approved: { icon: CircleCheck, color: PR_COLORS.green, label: "Approved" },
  declined: { icon: CircleMinus, color: PR_COLORS.gray, label: "Declined" },
} satisfies Record<ReviewerState, Look>;

const root = ref<HTMLElement>();
const details = ref<PrDetails | null>(null);
const error = ref("");
const now = ref(Date.now());
const size = ref({ width: 0, height: 0 });

const checks = computed(() => (details.value ? sortChecks(details.value.checks) : []));
const reviewers = computed(() => (details.value ? sortReviewers(details.value.reviewers) : []));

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
  details.value = null;
  error.value = "";
  try {
    const result = await props.load();
    if (mine === request) details.value = result;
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
    :aria-label="`Reviewers and checks of pull request ${id}`"
    class="bg-popover text-popover-foreground fixed z-50 flex max-h-[70vh] w-96 flex-col rounded-md border text-sm shadow-popover"
    :style="position"
  >
    <header class="flex items-start gap-2 border-b px-3 py-2">
      <p class="min-w-0 flex-1 truncate font-medium" :title="pr?.title">
        <span class="text-muted-foreground">#{{ id }}</span> {{ pr?.title ?? "" }}
      </p>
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
      v-else-if="details === null"
      class="text-muted-foreground flex items-center gap-2 px-3 py-3 text-xs"
    >
      <LoaderCircle class="size-3.5 animate-spin" />
      Reading the pull request…
    </div>
    <div v-else class="min-h-0 overflow-y-auto">
      <section class="border-b py-1" aria-label="Reviewers">
        <h3 class="flex items-baseline gap-2 px-3 pt-1 pb-0.5 text-xs font-medium">
          Reviewers
          <span class="text-muted-foreground font-normal">
            {{ reviewersSummary(details.reviewers) }}
          </span>
        </h3>
        <p v-if="!reviewers.length" class="text-muted-foreground px-3 py-1 text-xs">
          Nobody is asked to review.
        </p>
        <ul v-else>
          <li
            v-for="(reviewer, index) in reviewers"
            :key="`${reviewer.name}:${index}`"
            class="flex items-center gap-2 px-3 py-1"
          >
            <component
              :is="REVIEWER[reviewer.state].icon"
              class="size-4 shrink-0"
              :style="{ color: REVIEWER[reviewer.state].color }"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate text-xs">{{ reviewer.name }}</span>
            <span
              v-if="reviewer.required"
              class="bg-muted text-muted-foreground shrink-0 rounded px-1 text-[10px] leading-4"
            >
              Required
            </span>
            <span class="text-muted-foreground shrink-0 text-right text-xs">
              {{ REVIEWER[reviewer.state].label }}
            </span>
          </li>
        </ul>
      </section>

      <section class="py-1" aria-label="Checks">
        <h3 class="flex items-baseline gap-2 px-3 pt-1 pb-0.5 text-xs font-medium">
          Checks
          <span class="text-muted-foreground font-normal">
            {{ checksSummary(details.checks) }}
          </span>
        </h3>
        <p v-if="!checks.length" class="text-muted-foreground px-3 py-1 text-xs">
          No checks ran on the last commit.
        </p>
        <ul v-else>
          <li
            v-for="(check, index) in checks"
            :key="`${check.name}:${index}`"
            class="flex items-center gap-2 px-3 py-1"
          >
            <component
              :is="CHECK[check.state].icon"
              class="size-4 shrink-0"
              :style="{ color: CHECK[check.state].color }"
              :aria-label="CHECK[check.state].label"
            />
            <span class="min-w-0 flex-1 truncate text-xs">{{ check.name }}</span>
            <span
              v-if="check.required"
              class="bg-muted text-muted-foreground shrink-0 rounded px-1 text-[10px] leading-4"
            >
              Required
            </span>
            <span
              class="text-muted-foreground shrink-0 text-right text-xs whitespace-nowrap tabular-nums"
            >
              {{ checkDuration(check, now) }}
            </span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
