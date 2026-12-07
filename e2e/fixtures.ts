import process from "node:process";
import { expect, type Page, test as base } from "@playwright/test";

/** The modifier of the shortcuts: Cmd on a Mac, Ctrl elsewhere (the app reads either). */
export const MOD = process.platform === "darwin" ? "Meta" : "Control";

/** Opens the app on the demo repository, with a clean session, once its graph is drawn. */
export async function openDemo(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("e2e-started")) {
      localStorage.clear();
      sessionStorage.setItem("e2e-started", "1");
    }
  });
  await page.goto("/");
  await expect(page.getByRole("listbox", { name: "Commit graph" })).toBeVisible();
  // The commit details are read once the first rows of the graph are in.
  await expect(page.getByText(/\d+ changes/).first()).toBeVisible();
}

/** Clicks the row of the graph at `index` (0: the working tree row when there are changes). */
export async function clickGraphRow(page: Page, index: number, rowHeight = 23): Promise<void> {
  const graph = page.getByRole("listbox", { name: "Commit graph" });
  const box = await graph.boundingBox();
  if (!box) throw new Error("the graph is not shown");
  await graph.click({ position: { x: box.width - 260, y: index * rowHeight + rowHeight / 2 } });
}

export const test = base.extend<{ demo: Page }>({
  demo: async ({ page }, use) => {
    await openDemo(page);
    await use(page);
  },
});

export { expect };
