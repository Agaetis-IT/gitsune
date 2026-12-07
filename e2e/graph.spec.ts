import { clickGraphRow, expect, MOD, test } from "./fixtures";

test("opens the demo repository with its branches and its graph", async ({ demo: page }) => {
  await expect(page.getByRole("button", { name: "demo-repo" }).first()).toBeVisible();
  await expect(page.getByText("Local branches")).toBeVisible();
  await expect(page.getByRole("button", { name: "Fetch" })).toBeVisible();
  await expect(page.getByRole("separator", { name: "Resize the graph column" })).toBeVisible();
});

test("shows the details of a commit chosen with the keyboard", async ({ demo: page }) => {
  const graph = page.getByRole("listbox", { name: "Commit graph" });
  await graph.focus();
  await page.keyboard.press("Home");
  const title = page.getByRole("heading", { level: 2 });
  await expect(title).not.toHaveText("Working tree");
  const first = await title.textContent();
  await page.keyboard.press("ArrowDown");
  await expect(title).not.toHaveText(first ?? "");
  await expect(page.getByRole("heading", { name: /Changed files/ })).toBeVisible();
});

test("zooms the graph with the zoom bar", async ({ demo: page }) => {
  const level = page.getByRole("slider", { name: "Zoom level" });
  await expect(level).toHaveValue("100");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(level).toHaveValue("110");
  await page.getByRole("button", { name: /^Zoom 110%/ }).click();
  await expect(level).toHaveValue("100");
});

test("zooms the graph with Ctrl or Cmd and the wheel", async ({ demo: page }) => {
  const graph = page.getByRole("listbox", { name: "Commit graph" });
  await graph.hover();
  await page.keyboard.down(MOD);
  await page.mouse.wheel(0, -200);
  await page.keyboard.up(MOD);
  await expect(page.getByRole("slider", { name: "Zoom level" })).not.toHaveValue("100");
});

test("searches the commits and steps through the matches", async ({ demo: page }) => {
  await page.keyboard.press(`${MOD}+f`);
  const box = page.getByRole("searchbox", { name: "Search commits" });
  await expect(box).toBeFocused();
  await box.fill("parser");
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible();
  await box.press("Enter");
  await expect(page.getByText(/^2 of \d+$/)).toBeVisible();
  await box.press("Escape");
  await expect(box).toBeHidden();
});

test("runs a menu action from the command palette", async ({ demo: page }) => {
  await page.keyboard.press(`${MOD}+k`);
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await page.getByRole("combobox", { name: "Command" }).fill("search commits");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page.getByRole("searchbox", { name: "Search commits" })).toBeFocused();
});

test("selects the working tree row in the graph", async ({ demo: page }) => {
  await clickGraphRow(page, 0);
  await expect(page.getByRole("heading", { name: "Working tree", level: 2 })).toBeVisible();
});
