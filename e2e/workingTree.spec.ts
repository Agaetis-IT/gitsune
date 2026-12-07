import { clickGraphRow, expect, test } from "./fixtures";

test.beforeEach(async ({ demo: page }) => {
  await clickGraphRow(page, 0);
  await expect(page.getByRole("heading", { name: "Working tree", level: 2 })).toBeVisible();
});

test("stages and unstages a file", async ({ demo: page }) => {
  await page.getByRole("button", { name: "Stage README.md" }).click();
  await expect(page.getByRole("button", { name: "Unstage README.md" })).toBeVisible();
  await page.getByRole("button", { name: "Unstage README.md" }).click();
  await expect(page.getByRole("button", { name: "Stage README.md" })).toBeVisible();
});

test("commits the staged files, with an Undo", async ({ demo: page }) => {
  const commit = page.getByRole("button", { name: /^Commit \d+ files? to main$/ });
  await expect(commit).toBeDisabled();
  await page.getByRole("textbox", { name: "Commit summary" }).fill("Add the new tokens");
  await expect(commit).toBeEnabled();
  await commit.click();
  await expect(page.getByText(/^Committed [0-9a-f]{7}\.$/)).toBeVisible();
  // HEAD moved: the graph may go to the new commit, so the working tree is chosen again.
  await clickGraphRow(page, 0);
  await expect(page.getByRole("heading", { name: "Working tree", level: 2 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Unstage src/parser/tokens.ts" })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Commit undone: its changes are staged again.")).toBeVisible();
  await clickGraphRow(page, 0);
  await expect(page.getByRole("button", { name: "Unstage src/parser/tokens.ts" })).toBeVisible();
});
