<script setup lang="ts">
import { computed, ref, watch } from "vue";
import DialogNotice from "@/components/DialogNotice.vue";
import RefChip from "@/components/RefChip.vue";
import SwitchRow from "@/components/SwitchRow.vue";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { type RepoTab, useWorkspace } from "@/composables/useWorkspace";

const props = defineProps<{ tab: RepoTab }>();
const workspace = useWorkspace();

const REMOTE_TYPES = ["push", "pullStrategy", "deleteRemoteBranch", "pushTags"];

const dialog = computed(() => {
  const current = props.tab.dialog;
  return current && REMOTE_TYPES.includes(current.type) ? current : null;
});

const remote = ref("");
const setUpstream = ref(false);
/** A force push asks to be confirmed before it runs. */
const confirmingForce = ref(false);

watch(dialog, (next) => {
  if (next?.type === "pullStrategy") strategy.value = "merge";
  if (next?.type === "pushTags") remote.value = next.remote;
  if (next?.type !== "push") return;
  remote.value = next.remote;
  setUpstream.value = next.setUpstream;
  confirmingForce.value = false;
});

const busy = computed(() => props.tab.busy || props.tab.remote !== null);

/** How to bring in the remote commits when both sides have moved. */
const strategy = ref<"merge" | "rebase">("merge");
const ahead = computed(() => props.tab.status?.ahead ?? 0);
const behind = computed(() => props.tab.status?.behind ?? 0);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const branchName = computed(() => {
  const d = dialog.value;
  return (d?.type === "push" ? d.branch : "") || props.tab.headBranch || "HEAD";
});
const OPTION =
  "has-[:checked]:border-foreground has-[:checked]:bg-foreground/5 flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm";

function close() {
  workspace.closeDialog(props.tab);
}

/** Pushes the branch; a force push replaces what is on the remote, unless someone pushed since. */
function submitPush(forceWithLease = false) {
  const d = dialog.value;
  if (d?.type !== "push" || busy.value || !remote.value) return;
  void workspace.push(props.tab, {
    remote: remote.value,
    branch: d.branch || null,
    setUpstream: setUpstream.value,
    forceWithLease,
  });
}

function pullFirst() {
  close();
  void workspace.pull(props.tab);
}

const SELECT_CLASS =
  "border-input bg-background focus-visible:ring-ring/50 w-full rounded-md border px-3 py-1.5 text-sm outline-none focus-visible:ring-2";
</script>

<template>
  <!-- Hidden while the operation runs, so that its progress (bottom of the graph) is visible;
       it comes back if the operation fails, and is closed when it succeeds. -->
  <Dialog
    :open="dialog !== null && tab.remote === null"
    @update:open="(value) => !value && close()"
  >
    <DialogContent v-if="dialog" :class="dialog.type === 'push' ? 'sm:max-w-lg' : undefined">
      <!-- Push -->
      <form v-if="dialog.type === 'push'" class="space-y-4" @submit.prevent="submitPush()">
        <DialogHeader>
          <DialogTitle>Push {{ dialog.branch || "the current branch" }}</DialogTitle>
          <DialogDescription v-if="dialog.overwritten !== null">
            <RefChip remote>{{ dialog.remote }}/{{ dialog.branch }}</RefChip> moved since your last
            fetch.
          </DialogDescription>
          <DialogDescription v-else-if="dialog.reason">{{ dialog.reason }}</DialogDescription>
          <DialogDescription v-else>
            <template v-if="ahead > 0 && !dialog.branch"
              ><strong class="text-foreground">{{ plural(ahead, "commit") }}</strong> go from
            </template>
            <template v-else>Send the commits of </template>
            <RefChip>{{ branchName }}</RefChip> to
            <RefChip remote>{{ remote || "a remote" }}/{{ dialog.branch || branchName }}</RefChip
            >.
          </DialogDescription>
        </DialogHeader>
        <DialogNotice v-if="dialog.rejection" level="danger">
          <strong>The push was refused</strong>
          <pre class="text-muted-foreground">{{ dialog.rejection }}</pre>
        </DialogNotice>
        <!-- Force push refused because the remote moved: the remote was fetched again. -->
        <template v-if="dialog.overwritten !== null">
          <DialogNotice level="warn">
            <p v-if="dialog.overwritten.length === 0">
              Your branch already has every commit of
              <strong class="break-all">{{ dialog.remote }}/{{ dialog.branch }}</strong
              >: the force push drops nothing.
            </p>
            <template v-else>
              <strong>
                A force push drops
                {{
                  dialog.overwritten.length >= 50
                    ? "50 or more commits"
                    : plural(dialog.overwritten.length, "commit")
                }}
              </strong>
              that only {{ dialog.remote }}/{{ dialog.branch }} has:
              <ul class="bg-muted mt-1.5 max-h-40 overflow-auto rounded p-2 font-mono text-xs">
                <li v-for="commit in dialog.overwritten" :key="commit.id" class="truncate">
                  <span class="text-muted-foreground">{{ commit.id.slice(0, 7) }}</span>
                  {{ commit.summary }}
                </li>
              </ul>
            </template>
          </DialogNotice>
          <DialogFooter>
            <Button type="button" variant="outline" @click="close">Abort</Button>
            <Button
              type="button"
              variant="destructive"
              :disabled="!remote || busy"
              @click="submitPush(true)"
            >
              Force push
            </Button>
          </DialogFooter>
        </template>
        <template v-else>
          <label class="block text-sm font-medium">
            Remote
            <select
              v-model="remote"
              :class="[SELECT_CLASS, 'mt-1.5 font-normal']"
              aria-label="Remote"
            >
              <option v-for="name in dialog.remotes" :key="name" :value="name">{{ name }}</option>
            </select>
          </label>
          <p v-if="dialog.remotes.length === 0" class="text-destructive text-sm" role="alert">
            This repository has no remote. Add one in a terminal with
            <code>git remote add</code>.
          </p>
          <SwitchRow v-model="setUpstream">
            Track it
            <template #hint>
              Make {{ remote || "the remote" }}/{{ dialog.branch || branchName }} the upstream of
              this branch
            </template>
          </SwitchRow>
          <DialogNotice v-if="confirmingForce" level="danger">
            This replaces <strong class="break-all">{{ remote }}/{{ dialog.branch }}</strong> with
            your branch. The commits that are only on the remote are lost for everyone who relies on
            them. It is refused if someone pushed since your last fetch.
          </DialogNotice>
          <DialogFooter v-if="confirmingForce">
            <Button type="button" variant="outline" @click="confirmingForce = false">Back</Button>
            <Button
              type="button"
              variant="destructive"
              :disabled="!remote || busy"
              @click="submitPush(true)"
            >
              Force push
            </Button>
          </DialogFooter>
          <DialogFooter v-else>
            <span class="flex gap-1 sm:mr-auto">
              <Button v-if="dialog.canForce" type="button" variant="outline" @click="pullFirst">
                Pull first
              </Button>
              <Button
                type="button"
                variant="ghost"
                class="text-destructive hover:text-destructive"
                title="Replaces what is on the remote (--force-with-lease)"
                :disabled="!remote || busy"
                @click="confirmingForce = true"
              >
                Force push…
              </Button>
            </span>
            <Button type="button" variant="outline" @click="close">Cancel</Button>
            <Button type="submit" :disabled="!remote || busy">Push</Button>
          </DialogFooter>
        </template>
      </form>
      <!-- Push tags -->
      <form
        v-else-if="dialog.type === 'pushTags'"
        class="space-y-4"
        @submit.prevent="remote && !busy && workspace.pushTags(tab, remote, dialog.tag)"
      >
        <DialogHeader>
          <DialogTitle>
            {{ dialog.tag === null ? "Push all the tags" : `Push the tag ${dialog.tag}` }}
          </DialogTitle>
          <DialogDescription>
            {{
              dialog.tag === null
                ? "Sends every tag of this repository that the remote does not have."
                : "Sends this tag to a remote."
            }}
            A tag the remote already has at another commit is refused, never overwritten.
          </DialogDescription>
        </DialogHeader>
        <label class="block text-sm">
          Remote
          <select v-model="remote" :class="[SELECT_CLASS, 'mt-1']" aria-label="Remote">
            <option v-for="name in dialog.remotes" :key="name" :value="name">{{ name }}</option>
          </select>
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" @click="close">Cancel</Button>
          <Button type="submit" :disabled="!remote || busy">Push</Button>
        </DialogFooter>
      </form>

      <!-- Pull needs a strategy -->
      <form
        v-else-if="dialog.type === 'pullStrategy'"
        class="space-y-4"
        @submit.prevent="!busy && workspace.pull(tab, strategy)"
      >
        <DialogHeader>
          <DialogTitle>Your branch and the remote have both moved</DialogTitle>
          <DialogDescription>
            <template v-if="ahead > 0 || behind > 0">
              <RefChip>{{ branchName }}</RefChip> is
              <strong class="text-foreground">{{ ahead }} ahead</strong> and
              <strong class="text-foreground">{{ behind }} behind</strong> its upstream.
            </template>
            Nothing was changed yet.
          </DialogDescription>
        </DialogHeader>
        <fieldset class="space-y-2">
          <legend class="sr-only">How to bring the remote commits in</legend>
          <label :class="OPTION">
            <input
              v-model="strategy"
              type="radio"
              name="pull-strategy"
              value="merge"
              class="mt-1"
            />
            <span>
              <strong>Merge</strong>
              <span class="text-muted-foreground block text-xs">
                Keep both histories and add a merge commit.
              </span>
            </span>
          </label>
          <label :class="OPTION">
            <input
              v-model="strategy"
              type="radio"
              name="pull-strategy"
              value="rebase"
              class="mt-1"
            />
            <span>
              <strong>Rebase</strong>
              <span class="text-muted-foreground block text-xs">
                Replay your commits on top of the remote ones. A linear history.
              </span>
            </span>
          </label>
        </fieldset>
        <DialogNotice v-if="strategy === 'rebase' && ahead > 0" level="info">
          Your {{ plural(ahead, "commit") }} get new ids.
        </DialogNotice>
        <DialogFooter>
          <Button type="button" variant="outline" @click="close">Cancel</Button>
          <Button type="submit" :disabled="busy">
            {{ strategy === "rebase" ? "Pull with rebase" : "Pull with merge" }}
          </Button>
        </DialogFooter>
      </form>
      <!-- Delete a remote branch -->
      <form
        v-else-if="dialog.type === 'deleteRemoteBranch'"
        class="space-y-4"
        @submit.prevent="workspace.deleteRemoteBranch(tab, dialog.remote, dialog.branch)"
      >
        <DialogHeader>
          <DialogTitle>Delete {{ dialog.branch }} on {{ dialog.remote }}?</DialogTitle>
          <DialogDescription>
            The branch is removed from the server. Your local branch, if there is one, stays.
          </DialogDescription>
        </DialogHeader>
        <DialogNotice level="danger">
          It disappears for everyone who uses it. This cannot be undone from here.
        </DialogNotice>
        <DialogFooter>
          <Button type="button" variant="outline" @click="close">Cancel</Button>
          <Button type="submit" variant="destructive" :disabled="busy">Delete on the remote</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
