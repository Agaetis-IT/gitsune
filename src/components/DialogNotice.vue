<script setup lang="ts">
import { CircleAlert, Info, TriangleAlert } from "@lucide/vue";

/** The one notice of a dialog: information, something to watch for, or a danger or failure. */
defineProps<{ level: "info" | "warn" | "danger" }>();
</script>

<template>
  <div
    class="flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[13px] [&_pre]:mt-1 [&_pre]:font-mono [&_pre]:text-xs [&_pre]:whitespace-pre-wrap"
    :class="{
      'border-status-renamed/30 bg-status-renamed/10': level === 'info',
      'border-status-modified/35 bg-status-modified/10': level === 'warn',
      'border-destructive/40 bg-destructive/10': level === 'danger',
    }"
    :role="level === 'danger' ? 'alert' : 'status'"
  >
    <Info v-if="level === 'info'" class="mt-0.5 size-4 shrink-0 text-status-renamed" />
    <TriangleAlert
      v-else-if="level === 'warn'"
      class="mt-0.5 size-4 shrink-0 text-status-modified"
    />
    <CircleAlert v-else class="text-destructive mt-0.5 size-4 shrink-0" />
    <div class="min-w-0 flex-1"><slot /></div>
  </div>
</template>
