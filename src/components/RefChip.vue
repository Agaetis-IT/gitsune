<script setup lang="ts">
/** A branch name in a sentence: local ones outlined in orange, remote ones in green. */
defineProps<{ remote?: boolean }>();
</script>

<template>
  <span
    class="text-foreground inline-block max-w-full rounded-full border-[1.5px] px-1.5 align-baseline font-mono text-xs break-all"
    :class="remote ? 'border-emerald-500' : 'border-orange-500'"
    ><slot
  /></span>
</template>
