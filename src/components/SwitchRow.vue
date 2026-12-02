<script setup lang="ts">
import { useId } from "vue";

/** A setting with its effect written under it, instead of a checkbox followed by a sentence. */
const model = defineModel<boolean>({ required: true });
defineProps<{ disabled?: boolean }>();
const id = useId();
</script>

<template>
  <div class="flex items-center justify-between gap-4 text-sm">
    <label :for="id" class="min-w-0 flex-1">
      <span class="block"><slot /></span>
      <span v-if="$slots.hint" class="text-muted-foreground block text-xs"
        ><slot name="hint"
      /></span>
    </label>
    <input
      :id="id"
      v-model="model"
      type="checkbox"
      role="switch"
      :disabled="disabled"
      class="border-input bg-muted checked:bg-primary checked:border-primary focus-visible:ring-ring/50 before:bg-muted-foreground checked:before:bg-primary-foreground relative h-[18px] w-8 shrink-0 cursor-pointer appearance-none rounded-full border outline-none before:absolute before:top-px before:left-px before:size-3.5 before:rounded-full before:transition-transform before:content-[''] checked:before:translate-x-3.5 focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50"
    />
  </div>
</template>
