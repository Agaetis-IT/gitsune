<script setup lang="ts">
/** The application icon (`src-tauri/icons/gitsune.svg`): never recolored, never redrawn. */
import GitsuneMask from "@/components/GitsuneMask.vue";

const TAILS = [
  { d: "M512 600 L512 410 L232 130", color: "#b57bff", cx: 232, cy: 130 },
  { d: "M512 600 L512 410 L792 130", color: "#ff6b9d", cx: 792, cy: 130 },
  { d: "M512 600 L512 330 L380 198 L380 160", color: "#4cc9f0", cx: 380, cy: 160 },
  { d: "M512 600 L512 330 L644 198 L644 160", color: "#3ddc97", cx: 644, cy: 160 },
  { d: "M512 600 L512 110", color: "#ffc247", cx: 512, cy: 110 },
];
</script>

<template>
  <svg viewBox="0 0 1024 1024" role="img" aria-label="Gitsune">
    <rect width="1024" height="1024" rx="224" fill="#12162e" />
    <g fill="none" stroke-width="40" stroke-linecap="round" stroke-linejoin="round">
      <path v-for="tail in TAILS" :key="tail.d" :d="tail.d" :stroke="tail.color" />
    </g>
    <g fill="#ffffff" stroke-width="20">
      <circle
        v-for="tail in TAILS"
        :key="tail.color"
        :cx="tail.cx"
        :cy="tail.cy"
        r="34"
        :stroke="tail.color"
      />
    </g>
    <GitsuneMask />
  </svg>
</template>
