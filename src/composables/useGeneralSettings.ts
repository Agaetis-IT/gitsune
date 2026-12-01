import { ref } from "vue";
import { DEFAULT_AUTO_FETCH_MINUTES, isAutoFetchChoice } from "@/lib/autoFetch";

const RESTORE_KEY = "gitsune:restore-tabs";
const TICKET_KEY = "gitsune:ticket-prefill";
const FETCH_KEY = "gitsune:auto-fetch";
const UPDATE_KEY = "gitsune:update-check";
const DIFF_TERMINAL_KEY = "gitsune:difftool-in-terminal";

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true; // Storage unavailable: the default.
  }
}

/** A flag that is off unless switched on. */
function readOptIn(key: string): boolean {
  try {
    return localStorage.getItem(key) === "on";
  } catch {
    return false;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "on" : "off");
  } catch {
    // Not kept for the next session.
  }
}

/** Reopen the tabs of the last session at start (on unless switched off). */
const restoreTabs = ref(readFlag(RESTORE_KEY));
function readMinutes(): number {
  try {
    const raw = localStorage.getItem(FETCH_KEY);
    // Never chosen: the default. A choice, "Never" included, is kept.
    if (raw === null) return DEFAULT_AUTO_FETCH_MINUTES;
    const value = Number(raw);
    return isAutoFetchChoice(value) ? value : DEFAULT_AUTO_FETCH_MINUTES;
  } catch {
    return DEFAULT_AUTO_FETCH_MINUTES;
  }
}

/** Minutes between the automatic fetches (5 until chosen); 0 switches them off. */
const autoFetchMinutes = ref(readMinutes());
/** An empty commit box starts with the ticket of the branch (on unless switched off). */
const ticketPrefill = ref(readFlag(TICKET_KEY));
/** Look for a new version of the application once a day (on unless switched off). */
const updateCheck = ref(readFlag(UPDATE_KEY));

/** The external diff tool runs in the terminal chosen, for tools that print (off unless switched on). */
const diffInTerminal = ref(readOptIn(DIFF_TERMINAL_KEY));

export function useGeneralSettings() {
  function setDiffInTerminal(value: boolean) {
    diffInTerminal.value = value;
    writeFlag(DIFF_TERMINAL_KEY, value);
  }
  function setRestoreTabs(value: boolean) {
    restoreTabs.value = value;
    writeFlag(RESTORE_KEY, value);
  }
  function setTicketPrefill(value: boolean) {
    ticketPrefill.value = value;
    writeFlag(TICKET_KEY, value);
  }
  function setUpdateCheck(value: boolean) {
    updateCheck.value = value;
    writeFlag(UPDATE_KEY, value);
  }
  function setAutoFetchMinutes(value: number) {
    if (!isAutoFetchChoice(value)) return;
    autoFetchMinutes.value = value;
    try {
      localStorage.setItem(FETCH_KEY, String(value));
    } catch {
      // Not kept for the next session.
    }
  }
  return {
    restoreTabs,
    setRestoreTabs,
    ticketPrefill,
    setTicketPrefill,
    autoFetchMinutes,
    setAutoFetchMinutes,
    updateCheck,
    setUpdateCheck,
    diffInTerminal,
    setDiffInTerminal,
  };
}
