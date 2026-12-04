<script setup lang="ts">
/**
 * Shown while the application starts: the icon draws itself (the mask, then the five tails and
 * their stations), then the name. The ground, the text and the bar follow the theme; the mask
 * and the tails keep the colors of the logo.
 */
import GitsuneMask from "@/components/GitsuneMask.vue";

defineProps<{ message: string }>();

/** The five tails of the icon, in the order they are drawn, with their station. */
const TAILS = [
  { d: "M512 600 L512 110", color: "#ffc247", cx: 512, cy: 110 },
  { d: "M512 600 L512 330 L380 198 L380 160", color: "#4cc9f0", cx: 380, cy: 160 },
  { d: "M512 600 L512 330 L644 198 L644 160", color: "#3ddc97", cx: 644, cy: 160 },
  { d: "M512 600 L512 410 L232 130", color: "#b57bff", cx: 232, cy: 130 },
  { d: "M512 600 L512 410 L792 130", color: "#ff6b9d", cx: 792, cy: 130 },
];
</script>

<template>
  <div
    class="splash bg-background text-foreground fixed inset-0 z-[100] flex flex-col items-center justify-center gap-7"
    role="status"
    aria-live="polite"
  >
    <svg viewBox="0 0 1024 1024" class="size-[300px]" aria-hidden="true">
      <g fill="none" stroke-width="40" stroke-linecap="round" stroke-linejoin="round">
        <path
          v-for="(tail, index) in TAILS"
          :key="tail.d"
          class="splash-tail"
          pathLength="1"
          :d="tail.d"
          :stroke="tail.color"
          :style="{ animationDelay: `${0.45 + index * 0.12}s` }"
        />
      </g>
      <g fill="#f6f1e9" stroke-width="20">
        <circle
          v-for="(tail, index) in TAILS"
          :key="tail.color"
          class="splash-station"
          :cx="tail.cx"
          :cy="tail.cy"
          r="34"
          :stroke="tail.color"
          :style="{ animationDelay: `${1.2 + index * 0.08}s` }"
        />
      </g>
      <g class="splash-rise">
        <GitsuneMask />
      </g>
    </svg>
    <div class="splash-rise flex flex-col items-center gap-2.5" style="animation-delay: 1.6s">
      <h1 class="text-[44px] leading-[46px] font-bold tracking-[-0.03em]">Gitsune</h1>
      <p class="text-muted-foreground text-sm">{{ message }}</p>
    </div>
    <div
      class="splash-rise bg-muted h-[3px] w-[180px] overflow-hidden rounded-full"
      style="animation-delay: 1.8s"
    >
      <div class="splash-bar bg-brand h-full w-1/3 rounded-full" />
    </div>
  </div>
</template>

<style scoped>
.splash {
  transition: opacity 0.25s ease-out;
}
.splash.splash-leaving {
  opacity: 0;
}
.splash-tail {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: splash-draw 0.9s cubic-bezier(0.6, 0, 0.2, 1) both;
}
.splash-station {
  transform-box: fill-box;
  transform-origin: center;
  animation: splash-pop 0.45s cubic-bezier(0.3, 1.4, 0.5, 1) both;
}
.splash-rise {
  animation: splash-rise 0.6s ease-out both;
}
.splash-bar {
  animation: splash-slide 1.2s cubic-bezier(0.4, 0, 0.2, 1) 2s infinite both;
}
@keyframes splash-draw {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes splash-pop {
  0% {
    transform: scale(0);
  }
  70% {
    transform: scale(1.25);
  }
  100% {
    transform: scale(1);
  }
}
@keyframes splash-rise {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes splash-slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(300%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .splash-tail,
  .splash-station,
  .splash-rise,
  .splash-bar {
    animation: none;
    stroke-dashoffset: 0;
  }
}
</style>
