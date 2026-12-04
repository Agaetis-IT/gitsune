<script setup lang="ts">
/** A branch name in a sentence: outlined in the color of local or of remote refs. */
defineProps<{ remote?: boolean }>();
</script>

<template>
  <span
    class="text-foreground inline-block max-w-full rounded-full border-[1.5px] px-1.5 align-baseline font-mono text-xs break-all"
    :class="remote ? 'border-ref-remote' : 'border-ref-local'"
    ><slot
  /></span>
</template>
