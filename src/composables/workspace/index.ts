import type { WorkspaceContext } from "./context";
import { createBranches } from "./branches";
import { createCommit } from "./commit";
import { createExternal } from "./external";
import { createGraph } from "./graph";
import { createHosting } from "./hosting";
import { createMerge } from "./merge";
import { createNotices } from "./notices";
import { createPositions } from "./positions";
import { createRebase } from "./rebase";
import { createRemote } from "./remote";
import { createSearch } from "./search";
import { createSelection } from "./selection";
import { createSession } from "./session";
import { createStashAndReset } from "./stashAndReset";
import { createTabs } from "./tabs";
import { createWorkingTree } from "./workingTree";
import { createWorktrees } from "./worktrees";
import { createWrites } from "./writes";

/** Makes every part of the workspace; together they are what the parts call through `ctx.ws`. */
export function createParts(ctx: WorkspaceContext) {
  return {
    ...createNotices(ctx),
    ...createWrites(ctx),
    ...createSession(ctx),
    ...createTabs(ctx),
    ...createGraph(ctx),
    ...createSelection(ctx),
    ...createSearch(ctx),
    ...createWorkingTree(ctx),
    ...createCommit(ctx),
    ...createBranches(ctx),
    ...createRemote(ctx),
    ...createStashAndReset(ctx),
    ...createMerge(ctx),
    ...createRebase(ctx),
    ...createPositions(ctx),
    ...createWorktrees(ctx),
    ...createHosting(ctx),
    ...createExternal(ctx),
  };
}

/** Every function of the workspace, the internal ones included. */
export type WorkspaceInternals = ReturnType<typeof createParts>;
