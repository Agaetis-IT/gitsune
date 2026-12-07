import { createApp } from "vue";
import App from "./App.vue";
import SplashScreen from "@/components/SplashScreen.vue";
import { useGeneralSettings } from "@/composables/useGeneralSettings";
import { usePlatform } from "@/composables/usePlatform";
import { useWorkspace } from "@/composables/useWorkspace";
import { isTauri, tauriBackend } from "@/lib/backend";
import { leave } from "@/lib/splash";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./assets/main.css";

/** Shows the splash screen over the page until `start` is done; returns how to take it away. */
function showSplash(message: string): () => Promise<void> {
  const host = document.createElement("div");
  document.body.append(host);
  const splash = createApp(SplashScreen, { message });
  splash.mount(host);
  return async () => {
    const root = host.firstElementChild;
    if (root instanceof HTMLElement) await leave(root);
    splash.unmount();
    host.remove();
  };
}

async function start() {
  const restore = useGeneralSettings().restoreTabs.value;
  const hideSplash = showSplash(restore ? "Restoring your tabs…" : "Starting…");
  try {
    await load(restore);
  } finally {
    await hideSplash();
  }
}

async function load(restore: boolean) {
  // In a plain browser during development there is no Tauri backend: use recorded demo data.
  const demo = import.meta.env.DEV && !isTauri();
  const backend = demo
    ? await import("@/dev/fixtureBackend").then((m) => m.createFixtureBackend())
    : tauriBackend;
  // The editors, the terminals and the names the system gives things are known before anything shows.
  if (!demo) await usePlatform().load();
  const workspace = useWorkspace(backend);
  void workspace.watchRepos();
  createApp(App).mount("#app");
  if (demo) await workspace.openPath("demo-repo");
  else if (restore) await workspace.restoreSession();
}

void start();
