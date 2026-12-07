import { describe, expect, it } from "vitest";
import { diffBlocks } from "./diffBlocks";

const count = (blocks: string[], kind: string) => blocks.filter((b) => b === kind).length;

describe("diffBlocks", () => {
  it("colors as many blocks as lines changed, up to five", () => {
    expect(diffBlocks(1, 1)).toEqual(["added", "deleted", "none", "none", "none"]);
    expect(count(diffBlocks(48, 0), "added")).toBe(5);
    expect(diffBlocks(0, 0)).toEqual(["none", "none", "none", "none", "none"]);
  });

  it("splits the blocks between additions and deletions", () => {
    const blocks = diffBlocks(9, 4);
    expect(count(blocks, "added")).toBe(3);
    expect(count(blocks, "deleted")).toBe(2);
  });

  it("gives at least one block to a side that changed", () => {
    expect(count(diffBlocks(200, 1), "deleted")).toBe(1);
    expect(count(diffBlocks(1, 200), "added")).toBe(1);
  });
});
