import type { BranchPr } from "./api";
import type { IconName } from "./metro/icons";

/** What a branch shows for its pull request: one icon, in one color, with a sentence. */
export interface PrBadge {
  icon: IconName;
  color: string;
  title: string;
  id: number;
}

// Theme colors, as CSS variables: the canvas of the graph resolves them (see `resolveColor`).
const RED = "var(--destructive)";
const AMBER = "var(--status-modified)";
const GREEN = "var(--status-added)";
const BLUE = "var(--status-renamed)";
const GRAY = "var(--muted-foreground)";

/** The colors of the pull request states, shared with the popup of the checks. */
export const PR_COLORS = { red: RED, amber: AMBER, green: GREEN, blue: BLUE, gray: GRAY } as const;

/**
 * The badge of a pull request. A failing or running build comes first, then a review asking for
 * changes, then success or approval, then the plain state (draft or open). A `stale` badge
 * (the last refresh failed) is grey.
 */
export function prBadge(pr: BranchPr, stale = false): PrBadge {
  let icon: IconName = "git-pull-request";
  let color = pr.draft ? GRAY : BLUE;
  if (pr.checks === "failure") {
    icon = "x";
    color = RED;
  } else if (pr.review === "changesRequested") {
    icon = "x";
    color = AMBER;
  } else if (pr.checks === "pending") {
    icon = "clock";
    color = AMBER;
  } else if (pr.checks === "success" || pr.review === "approved") {
    icon = "check";
    color = GREEN;
  }
  const facts = [
    pr.draft ? "draft" : "open",
    ...(pr.review === "approved" ? ["approved"] : []),
    ...(pr.review === "changesRequested" ? ["changes requested"] : []),
    ...(pr.review === "pending" ? ["review required"] : []),
    ...(pr.checks === "failure" ? ["build failing"] : []),
    ...(pr.checks === "pending" ? ["build running"] : []),
    ...(pr.checks === "success" ? ["build passing"] : []),
  ];
  const note = stale ? " (could not be refreshed)" : "";
  return {
    icon,
    color: stale ? GRAY : color,
    title: `Pull request ${pr.id}: ${pr.title} · ${facts.join(", ")}${note}`,
    id: pr.id,
  };
}

/** The badges of a list of pull requests, by branch name. */
export function prBadges(items: readonly BranchPr[], stale = false): Map<string, PrBadge> {
  return new Map(items.map((pr) => [pr.branch, prBadge(pr, stale)]));
}
