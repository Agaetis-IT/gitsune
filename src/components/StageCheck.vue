<script setup lang="ts">
import { Check, Minus } from "@lucide/vue";
import type { StageState } from "@/lib/workingTree";

defineProps<{ state: StageState; label: string; disabled?: boolean }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <button
    type="button"
    role="checkbox"
    :aria-checked="state === 'staged' ? 'true' : state === 'partial' ? 'mixed' : 'false'"
    :aria-label="label"
    :title="label"
    :disabled="disabled"
    class="focus-visible:ring-ring/50 flex size-4 shrink-0 items-center justify-center rounded border transition-colors outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-40"
    :class="
      state === 'unstaged'
        ? 'border-muted-foreground bg-background hover:border-foreground'
        : 'bg-primary text-primary-foreground border-primary'
    "
    @click.stop="$emit('toggle')"
  >
    <Check v-if="state === 'staged'" class="size-3" :stroke-width="3" />
    <Minus v-else-if="state === 'partial'" class="size-3" :stroke-width="3" />
  </button>
</template>
