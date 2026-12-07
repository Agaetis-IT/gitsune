import process from "node:process";
import { defineConfig, devices } from "@playwright/test";

/** The port of the interface for the end-to-end tests (not the one of `bun run tauri dev`). */
const PORT = 4317;

/**
 * End-to-end tests of the interface in a browser, on the invented demo repository of
 * `bun run dev` (`src/dev`): they test the screens and the workspace, not the Rust backend.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    viewport: { width: 1400, height: 900 },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 } },
    },
  ],
  webServer: {
    command: `bunx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
