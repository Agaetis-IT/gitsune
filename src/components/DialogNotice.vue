<script setup lang="ts">
import { CircleAlert, Info, TriangleAlert } from "@lucide/vue";

/** The one notice of a dialog: information, something to watch for, or a danger or failure. */
defineProps<{ level: "info" | "warn" | "danger" }>();
</script>

<template>
  <div
    class="flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[13px] [&_pre]:mt-1 [&_pre]:font-mono [&_pre]:text-xs [&_pre]:whitespace-pre-wrap"
    :class="{
      'border-sky-500/30 bg-sky-500/10': level === 'info',
      'border-amber-500/35 bg-amber-500/10': level === 'warn',
      'border-destructive/40 bg-destructive/10': level === 'danger',
    }"
    :role="level === 'danger' ? 'alert' : 'status'"
  >
    <Info v-if="level === 'info'" class="mt-0.5 size-4 shrink-0 text-sky-600 dark:text-sky-400" />
    <TriangleAlert
      v-else-if="level === 'warn'"
      class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
    />
    <CircleAlert v-else class="text-destructive mt-0.5 size-4 shrink-0" />
    <div class="min-w-0 flex-1"><slot /></div>
  </div>
</template>
