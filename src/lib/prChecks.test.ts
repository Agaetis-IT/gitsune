import { describe, expect, it } from "vitest";
import type { PrCheck, PrReviewer } from "./api";
import {
  checkDuration,
  checksSummary,
  formatSpan,
  reviewersSummary,
  sortChecks,
  sortReviewers,
} from "./prChecks";

const check = (over: Partial<PrCheck>): PrCheck => ({
  name: "build",
  state: "success",
  required: false,
  startedAt: null,
  completedAt: null,
  ...over,
});

describe("pull request checks", () => {
  it("puts failures first, then running ones, required before optional, then by name", () => {
    const sorted = sortChecks([
      check({ name: "b", state: "success" }),
      check({ name: "lint", state: "pending" }),
      check({ name: "z", state: "failure" }),
      check({ name: "a", state: "success", required: true }),
      check({ name: "docs", state: "skipped" }),
      check({ name: "a", state: "failure", required: true }),
    ]);
    expect(sorted.map((c) => `${c.state}:${c.name}`)).toEqual([
      "failure:a",
      "failure:z",
      "pending:lint",
      "success:a",
      "success:b",
      "skipped:docs",
    ]);
  });

  it("formats spans of seconds, minutes and hours", () => {
    expect(formatSpan(45_000)).toBe("45s");
    expect(formatSpan(185_000)).toBe("3m 05s");
    expect(formatSpan(3_840_000)).toBe("1h 04m");
    expect(formatSpan(-5)).toBe("0s");
  });

  it("tells how long a check ran, or for how long it has been running", () => {
    const start = "2026-01-01T10:00:00Z";
    const now = Date.parse("2026-01-01T10:02:30Z");
    expect(
      checkDuration(check({ startedAt: start, completedAt: "2026-01-01T10:01:10Z" }), now),
    ).toBe("1m 10s");
    expect(checkDuration(check({ state: "pending", startedAt: start }), now)).toBe(
      "running for 2m 30s",
    );
    expect(checkDuration(check({ state: "pending" }), now)).toBe("");
    expect(checkDuration(check({ state: "success", startedAt: start }), now)).toBe("");
  });

  it("sums the checks up by state", () => {
    expect(
      checksSummary([
        check({ state: "success" }),
        check({ state: "failure" }),
        check({ state: "success" }),
        check({ state: "pending" }),
      ]),
    ).toBe("1 failing, 1 running, 2 passed");
    expect(checksSummary([])).toBe("");
  });

  it("puts the reviewers that block first, then the open requests, then the approvals", () => {
    const reviewer = (name: string, state: PrReviewer["state"], required = false): PrReviewer => ({
      name,
      state,
      required,
    });
    const reviewers = [
      reviewer("Ana", "approved"),
      reviewer("Bob", "pending"),
      reviewer("Cy", "waitingForAuthor"),
      reviewer("Dan", "pending", true),
      reviewer("Eve", "approvedWithSuggestions"),
    ];
    expect(sortReviewers(reviewers).map((r) => r.name)).toEqual(["Cy", "Dan", "Bob", "Eve", "Ana"]);
    expect(reviewersSummary(reviewers)).toBe("1 waiting for author, 2 pending, 2 approved");
    expect(reviewersSummary([])).toBe("");
  });
});
