/** How many blocks show the size of a change, as on GitHub. */
export const DIFF_BLOCKS = 5;

/**
 * The blocks of a file's diffstat: as many colored blocks as lines changed, up to five, split
 * between additions and deletions (each side that changed gets at least one); the rest are grey.
 */
export function diffBlocks(
  additions: number,
  deletions: number,
): Array<"added" | "deleted" | "none"> {
  const total = additions + deletions;
  const colored = Math.min(DIFF_BLOCKS, total);
  let added = total === 0 ? 0 : Math.round((colored * additions) / total);
  if (additions > 0 && added === 0) added = 1;
  if (deletions > 0 && added === colored) added = colored - 1;
  const deleted = colored - added;
  return Array.from({ length: DIFF_BLOCKS }, (_, i) =>
    i < added ? "added" : i < added + deleted ? "deleted" : "none",
  );
}
