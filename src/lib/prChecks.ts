import type { CheckState, PrCheck, PrReviewer, ReviewerState } from "./api";

/** Problems first, then what still runs, then what is done. */
const STATE_RANK: Record<CheckState, number> = {
  failure: 0,
  pending: 1,
  cancelled: 2,
  neutral: 3,
  success: 4,
  skipped: 5,
};

/** The checks in the order of the popup: by state, required ones first, then by name. */
export function sortChecks(checks: readonly PrCheck[]): PrCheck[] {
  return [...checks].sort(
    (a, b) =>
      STATE_RANK[a.state] - STATE_RANK[b.state] ||
      Number(b.required) - Number(a.required) ||
      a.name.localeCompare(b.name),
  );
}

/** `45s`, `3m 05s`, `1h 04m`. */
export function formatSpan(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/**
 * How long the check ran, or for how long it has been running; empty when the host does not
 * tell when it started.
 */
export function checkDuration(check: PrCheck, now: number): string {
  const started = check.startedAt ? Date.parse(check.startedAt) : NaN;
  if (Number.isNaN(started)) return "";
  const completed = check.completedAt ? Date.parse(check.completedAt) : NaN;
  if (!Number.isNaN(completed)) return formatSpan(completed - started);
  return check.state === "pending" ? `running for ${formatSpan(now - started)}` : "";
}

/** `2 failing, 1 running, 5 passed`, in the order of the popup. */
export function checksSummary(checks: readonly PrCheck[]): string {
  const count = (state: CheckState) => checks.filter((c) => c.state === state).length;
  const parts: Array<[number, string]> = [
    [count("failure"), "failing"],
    [count("pending"), "running"],
    [count("cancelled"), "cancelled"],
    [count("neutral"), "neutral"],
    [count("success"), "passed"],
    [count("skipped"), "skipped"],
  ];
  return parts
    .filter(([n]) => n > 0)
    .map(([n, label]) => `${n} ${label}`)
    .join(", ");
}

/** What blocks the pull request first, then who still has to answer, then the approvals. */
const REVIEWER_RANK: Record<ReviewerState, number> = {
  rejected: 0,
  changesRequested: 1,
  waitingForAuthor: 2,
  pending: 3,
  commented: 4,
  approvedWithSuggestions: 5,
  approved: 6,
  declined: 7,
};

/** The reviewers in the order of the popup: by state, required ones first, then by name. */
export function sortReviewers(reviewers: readonly PrReviewer[]): PrReviewer[] {
  return [...reviewers].sort(
    (a, b) =>
      REVIEWER_RANK[a.state] - REVIEWER_RANK[b.state] ||
      Number(b.required) - Number(a.required) ||
      a.name.localeCompare(b.name),
  );
}

/** `1 waiting for author, 2 approved`: approvals with suggestions count as approvals. */
export function reviewersSummary(reviewers: readonly PrReviewer[]): string {
  const count = (...states: ReviewerState[]) =>
    reviewers.filter((r) => states.includes(r.state)).length;
  const parts: Array<[number, string]> = [
    [count("rejected"), "rejected"],
    [count("changesRequested"), "changes requested"],
    [count("waitingForAuthor"), "waiting for author"],
    [count("pending"), "pending"],
    [count("commented"), "commented"],
    [count("approved", "approvedWithSuggestions"), "approved"],
    [count("declined"), "declined"],
  ];
  return parts
    .filter(([n]) => n > 0)
    .map(([n, label]) => `${n} ${label}`)
    .join(", ");
}
