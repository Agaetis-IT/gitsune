<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { isMono, isTruncated, placeTip, tipTarget, tipText } from "@/lib/truncationTip";

/**
 * One bubble for the whole window: hovering text that is cut with an ellipsis shows it in full.
 * It replaces the `title` of the browser, which is slow and cannot be read for a long path.
 */
const DELAY_MS = 300;

const text = ref("");
const mono = ref(false);
const shown = ref(false);
const bubble = ref<HTMLElement | null>(null);
const position = ref({ x: 0, y: 0 });

let current: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
// The `title` taken off an element while its bubble is on, so the browser does not add its own.
let held: { el: Element; title: string } | null = null;

function release() {
  if (held) held.el.setAttribute("title", held.title);
  held = null;
}

function hide() {
  clearTimeout(timer);
  current = null;
  shown.value = false;
  release();
}

async function show(el: HTMLElement) {
  text.value = tipText(el);
  mono.value = isMono(el);
  shown.value = true;
  await nextTick();
  if (current !== el || !bubble.value) return;
  position.value = placeTip(
    el.getBoundingClientRect(),
    { width: bubble.value.offsetWidth, height: bubble.value.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
  );
}

function onOver(event: MouseEvent) {
  const el = tipTarget(event.target);
  if (el === current) return;
  hide();
  if (!el || !isTruncated(el)) return;
  current = el;
  const titled = el.closest("[title]");
  const title = titled?.getAttribute("title");
  if (titled && title) {
    held = { el: titled, title };
    titled.removeAttribute("title");
  }
  timer = setTimeout(() => void show(el), DELAY_MS);
}

onMounted(() => {
  document.addEventListener("mouseover", onOver);
  document.addEventListener("mousedown", hide, true);
  document.addEventListener("keydown", hide, true);
  document.addEventListener("scroll", hide, true);
  window.addEventListener("blur", hide);
});
onBeforeUnmount(() => {
  hide();
  document.removeEventListener("mouseover", onOver);
  document.removeEventListener("mousedown", hide, true);
  document.removeEventListener("keydown", hide, true);
  document.removeEventListener("scroll", hide, true);
  window.removeEventListener("blur", hide);
});
</script>

<template>
  <div
    v-if="shown"
    ref="bubble"
    role="tooltip"
    class="bg-popover text-popover-foreground shadow-popover pointer-events-none fixed z-[100] max-w-[min(28rem,calc(100vw-1rem))] rounded-md border px-2 py-1 text-xs break-words whitespace-pre-wrap"
    :class="{ 'font-mono': mono }"
    :style="{ left: `${position.x}px`, top: `${position.y}px` }"
  >
    {{ text }}
  </div>
</template>
