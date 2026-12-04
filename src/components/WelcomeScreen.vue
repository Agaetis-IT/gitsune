<script setup lang="ts">
import { Download, FolderOpen, X } from "@lucide/vue";
import { computed, nextTick, ref, watch } from "vue";
import GitsuneIcon from "@/components/GitsuneIcon.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { type BlankTab, useWorkspace } from "@/composables/useWorkspace";
import { relativeTime } from "@/lib/blameRows";
import { repoNameFromUrl } from "@/lib/cloneUrl";
import { acceleratorKeys } from "@/lib/commandPalette";
import type { RecentRepo } from "@/lib/recents";

const props = defineProps<{
  recents: readonly RecentRepo[];
  error: string;
  busy: boolean;
  /** The blank tab this screen belongs to; its clone is shown here. */
  blank: BlankTab | null;
}>();
const emit = defineEmits<{ open: []; openRecent: [path: string]; forget: [path: string] }>();
const workspace = useWorkspace();

const PARENT_KEY = "gitsune.cloneParent";

function rememberedParent(): string {
  try {
    return localStorage.getItem(PARENT_KEY) ?? "";
  } catch {
    return "";
  }
}

const url = ref("");
const parent = ref(rememberedParent());
const name = ref("");
const nameTouched = ref(false);

// The folder is named after the repository, until the user chooses another name.
watch(url, (value) => {
  if (!nameTouched.value) name.value = repoNameFromUrl(value);
});

const cloning = computed(() => props.blank?.clone != null);

const mac = /Mac/i.test(navigator.userAgent);

/**
 * The recent repositories as stations of a metro map: each on a line of its own, in the lane
 * colors of the theme after the first one (the trunk, drawn down the left).
 */
const stations = computed(() =>
  props.recents.map((repo, index) => ({
    repo,
    color: `var(--lane-${String((index % 5) + 2).padStart(2, "0")})`,
    when: relativeTime(repo.openedAt / 1000),
  })),
);

/** The clone form is folded under its station, open while a clone runs or failed. */
const cloneOpen = ref(cloning.value || Boolean(props.blank?.cloneError));
const addressInput = ref<InstanceType<typeof Input> | null>(null);

async function openClone() {
  cloneOpen.value = true;
  await nextTick();
  (addressInput.value?.$el as HTMLInputElement | undefined)?.focus();
}
const canClone = computed(
  () =>
    !cloning.value &&
    !props.busy &&
    url.value.trim() !== "" &&
    parent.value.trim() !== "" &&
    name.value.trim() !== "",
);

async function browse() {
  const picked = await workspace.pickFolder("Choose the folder to clone into");
  if (picked) parent.value = picked;
}

function submit() {
  if (!canClone.value) return;
  try {
    localStorage.setItem(PARENT_KEY, parent.value.trim());
  } catch {
    // Not remembered: the folder is asked again next time.
  }
  void workspace.cloneRepository(url.value.trim(), parent.value.trim(), name.value.trim());
}
</script>

<template>
  <div class="h-full overflow-y-auto">
    <div class="mx-auto flex min-h-full w-full max-w-[1120px] flex-col px-8 pt-[72px] pb-10">
      <div class="flex flex-1 flex-wrap items-start gap-16">
        <div class="flex shrink grow basis-80 flex-col gap-5 pt-2">
          <GitsuneIcon class="size-[72px]" />
          <div class="space-y-2">
            <h1 class="text-[44px] leading-[46px] font-bold tracking-[-0.03em]">Gitsune</h1>
            <p class="text-muted-foreground max-w-80 text-[15px] leading-[22px]">
              Open a repository and follow each branch like a metro line.
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button size="lg" :disabled="busy || cloning" @click="emit('open')">
              <FolderOpen />
              Open a repository…
            </Button>
            <Button size="lg" variant="outline" :disabled="cloning" @click="openClone">
              <Download />
              Clone
            </Button>
          </div>
          <p v-if="error" class="text-destructive text-sm break-words" role="alert">
            {{ error }}
          </p>
          <p class="text-muted-foreground flex flex-wrap items-center gap-1 text-xs">
            <Kbd v-for="key in acceleratorKeys('CmdOrCtrl+O', mac)" :key="`o-${key}`">{{
              key
            }}</Kbd>
            to open ·
            <Kbd v-for="key in acceleratorKeys('CmdOrCtrl+K', mac)" :key="`k-${key}`">{{
              key
            }}</Kbd>
            for every command
          </p>
        </div>

        <div class="flex min-w-0 shrink grow-[999] basis-[520px] flex-col">
          <template v-if="stations.length">
            <h2
              class="text-muted-foreground mb-3 ml-[72px] text-[11px] font-semibold tracking-[0.06em] uppercase"
            >
              Recent
            </h2>
            <ul>
              <li
                v-for="(station, index) in stations"
                :key="station.repo.path"
                class="station hover:bg-accent group flex items-center rounded-xl"
                :style="{ '--line': station.color, animationDelay: `${index * 0.05}s` }"
              >
                <button
                  class="flex h-16 min-w-0 flex-1 items-center gap-2 rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  :disabled="busy || cloning"
                  @click="emit('openRecent', station.repo.path)"
                >
                  <svg class="size-16 shrink-0" viewBox="0 0 64 64" aria-hidden="true">
                    <path d="M14 0 V64" stroke="var(--lane-01)" stroke-width="5" />
                    <path
                      d="M14 14 Q14 32 32 32 H44"
                      fill="none"
                      stroke="var(--line)"
                      stroke-width="5"
                      stroke-linecap="round"
                    />
                    <circle
                      class="station-dot"
                      cx="48"
                      cy="32"
                      r="8"
                      fill="var(--card)"
                      stroke="var(--line)"
                      stroke-width="4"
                    />
                  </svg>
                  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span class="truncate text-[15px] leading-[22px] font-semibold">{{
                      station.repo.name
                    }}</span>
                    <span class="text-muted-foreground truncate font-mono text-xs">{{
                      station.repo.path
                    }}</span>
                  </span>
                  <span class="text-muted-foreground shrink-0 pr-2 text-xs">{{
                    station.when
                  }}</span>
                </button>
                <button
                  class="text-muted-foreground hover:text-foreground mr-3 rounded p-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  :aria-label="`Remove ${station.repo.name} from recent repositories`"
                  title="Remove from recent"
                  @click="emit('forget', station.repo.path)"
                >
                  <X class="size-3.5" />
                </button>
              </li>
            </ul>
          </template>

          <section aria-label="Clone a repository">
            <button
              class="station hover:bg-accent flex h-16 w-full items-center gap-2 rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              :aria-expanded="cloneOpen"
              @click="cloneOpen ? (cloneOpen = false) : openClone()"
            >
              <svg class="size-16 shrink-0" viewBox="0 0 64 64" aria-hidden="true">
                <path
                  v-if="stations.length"
                  d="M14 0 V14"
                  stroke="var(--lane-01)"
                  stroke-width="5"
                />
                <path
                  d="M14 14 Q14 32 32 32 H44"
                  fill="none"
                  stroke="var(--muted-foreground)"
                  stroke-width="3"
                  stroke-dasharray="4 5"
                  stroke-linecap="round"
                />
                <circle
                  cx="48"
                  cy="32"
                  r="8"
                  fill="var(--background)"
                  stroke="var(--muted-foreground)"
                  stroke-width="3"
                  stroke-dasharray="4 4"
                />
              </svg>
              <span class="flex flex-col gap-0.5">
                <span class="text-[15px] leading-[22px] font-semibold">Clone a repository</span>
                <span class="text-muted-foreground text-xs">{{
                  cloning ? "Cloning…" : "A new line, still to be built"
                }}</span>
              </span>
            </button>

            <form
              v-if="cloneOpen"
              class="bg-card mt-1 ml-[72px] space-y-3 rounded-xl border p-4"
              @submit.prevent="submit"
            >
              <label class="block text-[13px] font-medium">
                Repository address
                <Input
                  ref="addressInput"
                  v-model="url"
                  class="mt-1.5"
                  placeholder="https://github.com/team/project.git"
                  autocomplete="off"
                  spellcheck="false"
                  :disabled="cloning"
                  aria-label="Repository address"
                />
              </label>
              <div class="text-[13px] font-medium">
                <label for="clone-parent">Clone into</label>
                <div class="mt-1.5 flex gap-2">
                  <Input
                    id="clone-parent"
                    v-model="parent"
                    class="min-w-0 flex-1"
                    placeholder="Folder"
                    autocomplete="off"
                    spellcheck="false"
                    :disabled="cloning"
                  />
                  <Button type="button" variant="outline" :disabled="cloning" @click="browse">
                    Browse…
                  </Button>
                </div>
              </div>
              <label class="block text-[13px] font-medium">
                Folder name
                <Input
                  v-model="name"
                  class="mt-1.5"
                  autocomplete="off"
                  spellcheck="false"
                  :disabled="cloning"
                  aria-label="Folder name"
                  @input="nameTouched = true"
                />
              </label>
              <p v-if="blank?.cloneError" class="text-destructive text-sm break-words" role="alert">
                {{ blank.cloneError }}
              </p>
              <div class="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  :disabled="cloning"
                  @click="cloneOpen = false"
                >
                  Cancel
                </Button>
                <Button type="submit" :disabled="!canClone">
                  <Download />
                  {{ cloning ? "Cloning…" : "Clone" }}
                </Button>
              </div>
            </form>
          </section>
        </div>
      </div>
      <p class="text-muted-foreground mt-10 text-xs">Made by Agaetis</p>
    </div>
  </div>
</template>

<style scoped>
.station {
  animation: station-in 0.35s ease-out both;
}
.station:hover .station-dot {
  fill: var(--line);
}
@keyframes station-in {
  from {
    opacity: 0;
    transform: translateX(-8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .station {
    animation: none;
  }
}
</style>
