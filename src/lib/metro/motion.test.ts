import { describe, expect, it } from "vitest";
import { easeInOutCubic, easeOutCubic, movedRemoteRefs, rowsAddedAbove } from "./motion";

describe("rowsAddedAbove", () => {
  const ids = ["n2", "n1", "top", "older"];
  const idAt = (row: number) => ids[row];

  it("counts the rows above the commit that was at the top", () => {
    expect(rowsAddedAbove("top", idAt, 10)).toBe(2);
    expect(rowsAddedAbove("n2", idAt, 10)).toBe(0);
  });

  it("gives up past the limit, at a row not loaded, or when the commit is gone", () => {
    expect(rowsAddedAbove("top", idAt, 2)).toBeNull();
    expect(rowsAddedAbove("gone", idAt, 10)).toBeNull();
  });
});

describe("movedRemoteRefs", () => {
  const ref = (fullName: string, kind: string, target: string) => ({ fullName, kind, target });

  it("lists the remote branches that moved, not the local ones nor new ones", () => {
    const before = [
      ref("refs/remotes/origin/main", "remote", "a"),
      ref("refs/remotes/origin/dev", "remote", "b"),
      ref("refs/heads/main", "local", "a"),
    ];
    const after = [
      ref("refs/remotes/origin/main", "remote", "c"),
      ref("refs/remotes/origin/dev", "remote", "b"),
      ref("refs/remotes/origin/new", "remote", "d"),
      ref("refs/heads/main", "local", "c"),
    ];
    expect(movedRemoteRefs(before, after)).toEqual(["refs/remotes/origin/main"]);
  });
});

describe("easing", () => {
  it("starts at 0 and ends at 1", () => {
    for (const ease of [easeOutCubic, easeInOutCubic]) {
      expect(ease(0)).toBe(0);
      expect(ease(1)).toBe(1);
    }
  });
});
