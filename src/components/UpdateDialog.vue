<script setup lang="ts">
import { computed } from "vue";
import { Loader } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useUpdates } from "@/composables/useUpdates";
import { openExternal } from "@/lib/api";
import { linkTarget, renderMarkdown } from "@/lib/markdown";

const { open, checking, result, error, close, checkNow } = useUpdates();

const notesHtml = computed(() => renderMarkdown(result.value?.notes ?? ""));

/** A link in the notes opens in the system browser; the window never navigates. */
function onNotesClick(event: MouseEvent) {
  const anchor = (event.target as Element | null)?.closest("a");
  if (!anchor) return;
  event.preventDefault();
  const url = linkTarget(event.target);
  if (url) void openExternal(url).catch(() => {});
}

async function download() {
  if (!result.value) return;
  try {
    await openExternal(result.value.url);
  } catch {
    // The browser could not be started: the address is shown in the window.
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="(value) => !value && close()">
    <DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>
          {{ result?.available ? "A new version is available" : "Updates" }}
        </DialogTitle>
        <DialogDescription v-if="result?.available">
          Gitsune {{ result.latest }} is out; you have {{ result.current }}. The packages are on the
          page of the release: download the one for your system and install it over the current one.
        </DialogDescription>
        <DialogDescription v-else>
          The latest published release is read from GitHub. Nothing about you or your repositories
          is sent.
        </DialogDescription>
      </DialogHeader>

      <p v-if="checking" class="text-muted-foreground flex items-center gap-2 text-sm">
        <Loader class="size-4 animate-spin" /> Looking for a new version…
      </p>
      <p v-else-if="error" class="text-destructive text-sm" role="alert">{{ error }}</p>
      <p v-else-if="result && !result.available" class="text-sm">
        Gitsune {{ result.current }} is the latest version.
      </p>
      <template v-else-if="result">
        <h3 class="text-sm font-semibold">What is new in {{ result.latest }}</h3>
        <!-- eslint-disable vue/no-v-html -- sanitized by renderMarkdown -->
        <div
          v-if="notesHtml"
          class="release-notes bg-muted max-h-64 overflow-auto rounded p-3 text-xs"
          @click="onNotesClick"
          v-html="notesHtml"
        ></div>
        <!-- eslint-enable vue/no-v-html -->
        <p v-else class="text-muted-foreground text-sm">The release has no notes.</p>
        <p class="text-muted-foreground text-xs break-all">{{ result.url }}</p>
      </template>

      <DialogFooter class="gap-2 sm:flex-wrap">
        <Button v-if="error" variant="outline" :disabled="checking" @click="checkNow()">
          Try again
        </Button>
        <Button variant="outline" @click="close()">
          {{ result?.available ? "Later" : "Close" }}
        </Button>
        <Button v-if="result?.available" @click="download()">Open the download page</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.release-notes :deep(h1),
.release-notes :deep(h2),
.release-notes :deep(h3) {
  font-weight: 600;
  margin: 0.75em 0 0.35em;
}
.release-notes :deep(h1) {
  font-size: 1.15em;
}
.release-notes :deep(h2) {
  font-size: 1.05em;
}
.release-notes :deep(:first-child) {
  margin-top: 0;
}
.release-notes :deep(p) {
  margin: 0.5em 0;
}
.release-notes :deep(ul),
.release-notes :deep(ol) {
  margin: 0.5em 0;
  padding-left: 1.4em;
}
.release-notes :deep(ul) {
  list-style: disc;
}
.release-notes :deep(ol) {
  list-style: decimal;
}
.release-notes :deep(a) {
  color: var(--primary);
  text-decoration: underline;
  cursor: pointer;
}
.release-notes :deep(code) {
  background: var(--background);
  border-radius: 0.25rem;
  padding: 0.05em 0.3em;
  font-family: ui-monospace, monospace;
}
.release-notes :deep(pre) {
  background: var(--background);
  border-radius: 0.25rem;
  padding: 0.5rem;
  overflow-x: auto;
}
.release-notes :deep(pre code) {
  padding: 0;
}
.release-notes :deep(blockquote) {
  border-left: 3px solid var(--border);
  padding-left: 0.75em;
  color: var(--muted-foreground);
}
.release-notes :deep(table) {
  border-collapse: collapse;
  margin: 0.5em 0;
}
.release-notes :deep(th),
.release-notes :deep(td) {
  border: 1px solid var(--border);
  padding: 0.2em 0.5em;
  text-align: left;
}
</style>
