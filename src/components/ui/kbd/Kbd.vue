<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from 'cn'

const props = defineProps<{
  class?: HTMLAttributes['class']
}>()
</script>

<template>
  <kbd
    data-slot="kbd"
    :class="cn(
      'bg-muted text-muted-foreground inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-sm border border-b-2 px-1 font-sans text-[11px] leading-none font-medium select-none',
      props.class,
    )"
  >
    <slot />
  </kbd>
</template>
