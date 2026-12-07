<script setup lang="ts">
import { Minus, Plus } from "@lucide/vue";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import type { GraphMeta, GraphRow, Lane, RefInfo } from "@/lib/api";
import type { PrBadge } from "@/lib/prStatus";
import {
  draw,
  type DrawMarks,
  type HeadMarker,
  type PillRect,
  type Theme,
  type WipRow,
} from "@/lib/metro/draw";
import { isOnStation, laneAt, laneVerticalRange, rowAtY } from "@/lib/metro/geometry";
import {
  clampZoom,
  colX,
  type Density,
  graphContentWidth,
  metricsFor,
  rowCenterY,
  rowTop,
  scaleMetrics,
  ZOOM,
} from "@/lib/metro/metrics";
import { GRAPH_WIDTH_MIN, REFS_WIDTH, useGraphSettings } from "@/composables/useGraphSettings";
import { useTheme } from "@/composables/useTheme";
import { laneColor } from "@/lib/metro/palette";
import { type FetchPage, RowCache } from "@/lib/metro/rowCache";
import {
  animate,
  easeInOutCubic,
  easeOutCubic,
  movedRemoteRefs,
  prefersReducedMotion,
  rowsAddedAbove,
} from "@/lib/metro/motion";

/** What was right-clicked in the graph. */
export type GraphContextTarget =
  | { kind: "ref"; ref: RefInfo; commit: GraphRow | undefined; clientX: number; clientY: number }
  | { kind: "commit"; commit: GraphRow; clientX: number; clientY: number }
  | { kind: "lane"; lane: Lane; clientX: number; clientY: number };

const props = withDefaults(
  defineProps<{
    meta: GraphMeta;
    fetchPage: FetchPage;
    density?: Density;
    /** Zoom on top of the density: 1 is its size. */
    zoom?: number;
    selected?: number | null;
    /** The commit the selected one is compared with, marked in the graph. */
    compareRow?: number | null;
    /** Vertical scroll to restore when the graph is shown (in pixels). */
    initialScrollTop?: number;
    /** Lane drawn in full while the others fade. */
    highlightLane?: number | null;
    /** Rows matching the current search, tinted. */
    matches?: readonly number[];
    /**
     * Where to put the view when `meta` is replaced by a refreshed graph. Without it a new
     * graph starts at the top.
     */
    anchor?: { row: number; offset: number } | null;
    /** A working tree row pinned above the graph. */
    wip?: WipRow | null;
    /** The row of the commit HEAD points at, tinted in the graph. */
    headRow?: number | null;
    /** The initials of the author in the stations (the stations are then bigger). */
    initials?: boolean;
    /** The pull request badge of each branch, by branch name. */
    prBadges?: ReadonlyMap<string, PrBadge>;
    /** The author whose commits stay in full while the others fade (`personKey`). */
    focusAuthor?: string | null;
    /** A fetch, pull or push is running: trains run along the lane of HEAD. */
    busy?: boolean;
    /** A merge, rebase, cherry-pick or revert stopped (on conflicts): HEAD becomes a signal. */
    alert?: boolean;
    /** The merge commit the user just made: the merged branch is drawn running into it. */
    mergedCommit?: string | null;
  }>(),
  {
    density: "compact",
    zoom: 1,
    selected: null,
    compareRow: null,
    initialScrollTop: 0,
    highlightLane: null,
    matches: () => [],
    anchor: null,
    wip: null,
    headRow: null,
    initials: true,
    prBadges: undefined,
    focusAuthor: null,
    busy: false,
    alert: false,
    mergedCommit: null,
  },
);

const emit = defineEmits<{
  "update:selected": [row: number | null];
  "update:density": [density: Density];
  "update:zoom": [zoom: number];
  "update:scrollTop": [scrollTop: number];
  /** The commit at the top of the view and how far it is scrolled (to keep the place on refresh). */
  "update:topCommit": [top: { id: string; offset: number } | null];
  /** The pinned working tree row was clicked. */
  wipClick: [];
  /** Right click on a ref label, a commit row or a lane line (positions are window coordinates). */
  contextMenu: [target: GraphContextTarget];
  select: [row: GraphRow];
  /** Shift, Cmd or Ctrl click on a commit while another one is selected. */
  compare: [row: GraphRow];
  /** Double click on a ref label (`ref` set) or on a commit row. */
  activate: [target: { commit: GraphRow; ref: RefInfo | null }];
  /** The pull request badge of a branch label was clicked (`x`, `y`: in the window). */
  prClick: [target: { id: number; x: number; y: number }];
  /** The `+N` label of a commit was clicked: the branches it hides (positions are window coordinates). */
  moreRefs: [
    target: {
      items: Array<{ label: string; ref: RefInfo }>;
      commit: GraphRow | undefined;
      clientX: number;
      clientY: number;
    },
  ];
  /** The first and last rows in view, to tell where the rest of the graph is. */
  range: [first: number, last: number];
  /** A lane line was clicked (position relative to this component); `null` for any other click. */
  laneClick: [target: { lane: Lane; x: number; y: number } | null];
  error: [message: string];
}>();

const scroller = ref<HTMLDivElement>();
const canvas = ref<HTMLCanvasElement>();
const viewW = ref(0);
const viewH = ref(0);
const hoverRow = ref<number | null>(null);
const tooltip = ref<{ row: GraphRow; x: number; y: number } | null>(null);

const graphSettings = useGraphSettings();
const { refsWidth, graphWidth, columns } = graphSettings;

/** Height of the header with the names of the columns. */
const HEADER_H = 24;
/** Room kept for the commit message when a column is resized. */
const MESSAGE_MIN_W = 200;

const metrics = computed(() => scaleMetrics(metricsFor(props.density, props.initials), props.zoom));
const matchSet = computed(() => new Set(props.matches));
/** Height taken by the pinned working tree row. */
const inset = computed(() => (props.wip ? metrics.value.rowH : 0));
const contentH = computed(() => props.meta.total * metrics.value.rowH + inset.value);
const graphContentW = computed(() => graphContentWidth(props.meta.maxCols, metrics.value));
/** Left edge of the lane area: the column of branch labels comes first. */
const graphX = computed(() =>
  Math.min(refsWidth.value, Math.max(REFS_WIDTH.min, viewW.value - MESSAGE_MIN_W - 120)),
);
// The lane area fits the graph, up to ~45% of the rest, and scrolls sideways on its own; the user
// can give it a width of their own.
const graphViewportW = computed(() => {
  const room = Math.max(GRAPH_WIDTH_MIN, viewW.value - graphX.value);
  if (graphWidth.value !== null) {
    return Math.max(GRAPH_WIDTH_MIN, Math.min(graphWidth.value, room - MESSAGE_MIN_W));
  }
  return Math.min(graphContentW.value, Math.max(120, Math.floor(room * 0.45)));
});
const spacerW = computed(
  () => viewW.value + Math.max(0, graphContentW.value - graphViewportW.value),
);
const textX = computed(() => graphX.value + graphViewportW.value + 12);

/** Whether a position (relative to the scroller) is over the lane area. */
const inGraph = (x: number) => x >= graphX.value && x < graphX.value + graphViewportW.value;

let scrollTop = 0;
let scrollLeft = 0;
let frame = 0;
let pendingSelect: number | null = null;
/** A refreshed graph is loading: keep showing the previous picture until its rows arrive. */
let reloading = false;
let reloadTimer: ReturnType<typeof setTimeout> | undefined;
let reportedTop: { id: string; offset: number } | null = null;
/** Ref labels as last drawn, for right-click hit testing. */
let lastPills: PillRect[] = [];
/** The "you are here" dot of the HEAD label as last drawn, animated over the canvas. */
const headMarker = ref<HeadMarker | null>(null);
/** Width of the bar at the start of the HEAD row (in unzoomed pixels): the waves stay off it. */
const HEAD_BAR_W = 5;
/** How long the animation after a change of HEAD runs (two waves of 2.2 s). */
const HEAD_CHANGE_MS = 4400;
/** Bumped when HEAD changes, to start the animation of the change again. */
const headChange = ref(0);
let headChangeTimer: ReturnType<typeof setTimeout> | undefined;
const headState = computed(() => {
  if (headChange.value > 0) return "change";
  return hoverRow.value !== null && hoverRow.value === props.headRow ? "hover" : "idle";
});

// ---- Animations over the canvas (the canvas itself only moves for a short while) ----

/** Stations, working tree circle and labels as last drawn, for the layers over the canvas. */
const marks = shallowRef<DrawMarks>({ stations: [], wip: null });
const pillMarks = shallowRef<PillRect[]>([]);
/** Rows still sliding into place after new commits arrived on top (in pixels, eases to 0). */
let slideOffset = 0;
/** A merged branch being drawn into its merge commit. */
let reveal: { row: number; progress: number } | null = null;
/** Animations of the canvas running now, to stop on unmount. */
const stoppers = new Set<() => void>();
const timers = new Set<ReturnType<typeof setTimeout>>();
function later(ms: number, run: () => void) {
  const timer = setTimeout(() => {
    timers.delete(timer);
    run();
  }, ms);
  timers.add(timer);
}
function run(duration: number, onFrame: (progress: number) => void): Promise<void> {
  return new Promise((resolve) => {
    const stop = animate(
      duration,
      (progress) => {
        onFrame(progress);
        render();
      },
      () => {
        stoppers.delete(stop);
        resolve();
      },
    );
    stoppers.add(stop);
  });
}

let effectId = 0;
/** Waves sent by a station (new commit, merge, jump), by row. */
const rings = ref<Array<{ id: number; row: number }>>([]);
/** A row lit for a moment after a jump. */
const flashes = ref<Array<{ id: number; row: number }>>([]);
/** Labels pulsing because a remote branch in them moved, by full name of that branch. */
const pulses = ref<Array<{ id: number; ref: string }>>([]);
/** A picture of a label as it was, gliding to where the branch is now. */
const ghosts = ref<
  Array<{
    id: number;
    url: string;
    x: number;
    y: number;
    w: number;
    h: number;
    dx: number;
    dy: number;
  }>
>([]);
/** The lane under the pointer, with a glow running along it once. */
const glow = ref<{ id: number; lane: number } | null>(null);

function addEffect<T extends { id: number }>(
  list: { value: T[] },
  item: Omit<T, "id">,
  ms: number,
) {
  const id = ++effectId;
  list.value = [...list.value, { ...item, id } as T];
  later(ms, () => (list.value = list.value.filter((e) => e.id !== id)));
}
const ring = (row: number) => addEffect(rings, { row }, 3400);

const stationAt = computed(() => new Map(marks.value.stations.map((st) => [st.row, st])));
/** Top of a row in the layers below the working tree row (follows the scroll). */
function rowY(row: number) {
  void marks.value;
  return rowTop(row, metrics.value) - scrollTop;
}
/** The color of the lane of a row, for the flash of a jump. */
function rowColor(row: number) {
  const data = cache.getRow(row);
  const lane = data ? props.meta.lanes[data.lane] : undefined;
  return laneColor(theme.palette, lane?.color ?? null);
}

/** Where the straight line of a lane is in view (positions of the graph layer). */
function laneSpan(laneId: number) {
  const lane = props.meta.lanes[laneId];
  const vertical = lane ? laneVerticalRange(lane) : null;
  if (!lane || !vertical) return null;
  const m = metrics.value;
  const x = colX(lane.col, m) - scrollLeft;
  const top = Math.max(0, rowCenterY(vertical.from, m) - scrollTop);
  const bottom = Math.min(viewH.value - inset.value, rowCenterY(vertical.to, m) - scrollTop);
  if (bottom - top < 4 || x < -m.lineW || x > graphViewportW.value + m.lineW) return null;
  return { x, top, bottom, w: m.lineW, color: laneColor(theme.palette, lane.color) };
}

const glowSpan = computed(() => {
  void marks.value; // follows the scroll
  return glow.value ? { id: glow.value.id, ...laneSpan(glow.value.lane) } : null;
});
/** The lane of HEAD, from its commit down, while a fetch, pull or push runs. */
const trainSpan = computed(() => {
  void marks.value;
  if (!props.busy || props.headRow === null || prefersReducedMotion()) return null;
  const data = cache.getRow(props.headRow);
  const span = data ? laneSpan(data.lane) : null;
  if (!span) return null;
  const head = rowCenterY(props.headRow, metrics.value) - scrollTop;
  const top = Math.max(span.top, head);
  return span.bottom - top < 4 ? null : { ...span, top };
});
/** The station of HEAD as a signal while an operation is stopped. */
const signal = computed(() =>
  props.alert && props.headRow !== null ? (stationAt.value.get(props.headRow) ?? null) : null,
);
/**
 * Marks along the scrollbar: HEAD, the selection, search results and the tips of local branches,
 * at most one per pixel row of the track (the most important kind wins).
 */
const scrollMarks = computed(() => {
  const total = props.meta.total;
  const trackH = viewH.value - inset.value;
  if (total === 0 || trackH < 40 || contentH.value <= viewH.value) return [];
  type Mark = { row: number; kind: "head" | "selected" | "match" | "tip"; title: string };
  const rank = { head: 0, selected: 1, match: 2, tip: 3 };
  const byPixel = new Map<number, Mark & { y: number }>();
  const add = (mark: Mark) => {
    const y = Math.round((mark.row / total) * (trackH - 4));
    const there = byPixel.get(y);
    if (!there || rank[mark.kind] < rank[there.kind]) byPixel.set(y, { ...mark, y });
  };
  for (const ref of props.meta.refs) {
    if (ref.kind === "local" && !ref.isHead) add({ row: ref.row, kind: "tip", title: ref.name });
  }
  for (const row of props.matches) add({ row, kind: "match", title: "Search result" });
  if (props.selected !== null)
    add({ row: props.selected, kind: "selected", title: "Selected commit" });
  const head = props.meta.refs.find((ref) => ref.isHead);
  if (props.headRow !== null)
    add({ row: props.headRow, kind: "head", title: `HEAD${head ? ` · ${head.name}` : ""}` });
  return [...byPixel.values()];
});
const headLaneColor = computed(() => {
  const head = props.meta.refs.find((ref) => ref.isHead);
  const lane = head ? props.meta.lanes[head.lane] : undefined;
  return laneColor(appTheme.palette.value, lane?.color ?? null);
});

/** The working tree circle turns while there are changes. */
const wipTurning = computed(() => (props.wip?.count ?? 0) > 0);
const pulseRects = computed(() =>
  pulses.value.flatMap((pulse) => {
    const pill = pillMarks.value.find((p) => !p.badge && p.members?.includes(pulse.ref));
    return pill ? [{ id: pulse.id, x: pill.x, y: pill.y, w: pill.w, h: pill.h }] : [];
  }),
);

/** Pictures of the labels with a remote branch, before a refresh, to glide them where they go. */
function snapshotRemoteLabels() {
  const el = canvas.value;
  if (!el || prefersReducedMotion()) return [];
  const dpr = window.devicePixelRatio || 1;
  const shots: Array<{
    members: string[];
    x: number;
    y: number;
    w: number;
    h: number;
    url: string;
  }> = [];
  for (const pill of lastPills) {
    if (
      pill.badge ||
      pill.more ||
      !pill.members?.some((name) => name.startsWith("refs/remotes/"))
    ) {
      continue;
    }
    const cut = document.createElement("canvas");
    cut.width = Math.ceil(pill.w * dpr);
    cut.height = Math.ceil(pill.h * dpr);
    cut
      .getContext("2d")
      ?.drawImage(
        el,
        pill.x * dpr,
        pill.y * dpr,
        cut.width,
        cut.height,
        0,
        0,
        cut.width,
        cut.height,
      );
    shots.push({
      members: pill.members,
      x: pill.x,
      y: pill.y,
      w: pill.w,
      h: pill.h,
      url: cut.toDataURL(),
    });
  }
  return shots;
}

interface Arrival {
  /** The commit at the top before the refresh (the view was at the top), else `null`. */
  topId: string | null;
  refsBefore: GraphMeta["refs"];
  shots: ReturnType<typeof snapshotRemoteLabels>;
}
let arrival: Arrival | null = null;
/** The merge commit already shown running in, so it is shown once. */
let mergeShown: string | null = null;

/** After a refresh, once its rows are in: new commits slide in, moved remote branches travel. */
async function playArrival(what: Arrival) {
  if (prefersReducedMotion()) return;
  const rowH = metrics.value.rowH;
  const merged = props.mergedCommit !== mergeShown ? props.mergedCommit : null;
  const mergeRow = merged ? rowsAddedAbove(merged, (row) => cache.getRow(row)?.id, 40) : null;
  if (mergeRow !== null) {
    mergeShown = merged;
    reveal = { row: mergeRow, progress: 0 };
  }

  const added =
    what.topId !== null && scrollTop === 0
      ? rowsAddedAbove(what.topId, (row) => cache.getRow(row)?.id, 30)
      : null;
  if (added) {
    await run(450, (p) => (slideOffset = added * rowH * (1 - easeOutCubic(p))));
    slideOffset = 0;
    for (let row = 0; row < added; row++) if (row !== mergeRow) ring(row);
  }

  if (mergeRow !== null) {
    await run(900, (p) => (reveal = { row: mergeRow, progress: easeInOutCubic(p) }));
    reveal = null;
    render();
    ring(mergeRow);
  }

  const moved = movedRemoteRefs(what.refsBefore, props.meta.refs);
  for (const name of moved) {
    const to = lastPills.find((p) => !p.badge && p.members?.includes(name));
    if (!to) continue;
    const from = what.shots.find((shot) => shot.members.includes(name));
    if (from && (Math.abs(from.x - to.x) > 2 || Math.abs(from.y - to.y) > 2)) {
      addEffect(
        ghosts,
        {
          url: from.url,
          x: from.x,
          y: from.y,
          w: from.w,
          h: from.h,
          dx: to.x + to.w - from.w - from.x,
          dy: to.y - from.y,
        },
        800,
      );
      later(700, () => addEffect(pulses, { ref: name }, 2300));
    } else {
      addEffect(pulses, { ref: name }, 2300);
    }
  }
}

const cache = new RowCache({
  fetchPage: (cursor, limit) => props.fetchPage(cursor, limit),
  onUpdate: () => {
    if (pendingSelect !== null) {
      const row = cache.getRow(pendingSelect);
      if (row) {
        pendingSelect = null;
        emit("select", row);
      }
    }
    if (reloading) {
      const { first, last } = visibleRange();
      if (cache.has(first, last)) endReload();
    }
    reportTop();
    scheduleDraw();
  },
  onError: (error) => emit("error", String(error)),
});

const appTheme = useTheme();

/** The CSS variables the colors of the pull request badges name. */
const PR_VARS = [
  "--destructive",
  "--status-modified",
  "--status-added",
  "--status-renamed",
  "--muted-foreground",
];

function readTheme(): Theme {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const dark = root.classList.contains("dark");
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const vars: Record<string, string> = {};
  for (const name of PR_VARS) vars[name] = read(name, "");
  return {
    background: read("--card", dark ? "#151933" : "#ffffff"),
    foreground: read("--foreground", dark ? "#f6f1e9" : "#12162e"),
    muted: read("--muted-foreground", dark ? "#a2a6c2" : "#5b5f7a"),
    brand: read("--brand", dark ? "#ff6a55" : "#c4392a"),
    brandSubtle: read("--brand-subtle", dark ? "#3a1f2a" : "#fbe6df"),
    highlight: read("--status-modified", dark ? "#ffc247" : "#946500"),
    palette: appTheme.palette.value,
    vars,
  };
}
let theme = readTheme();

function visibleRange() {
  const m = metrics.value;
  const first = Math.max(0, Math.floor(scrollTop / m.rowH));
  const last = Math.min(
    props.meta.total - 1,
    Math.floor((scrollTop + viewH.value - inset.value) / m.rowH),
  );
  return { first, last };
}

function loadVisible() {
  const { first, last } = visibleRange();
  cache.ensure(first, last, props.meta.total);
}

function endReload() {
  reloading = false;
  clearTimeout(reloadTimer);
  scheduleDraw();
  const what = arrival;
  arrival = null;
  if (what) void nextTick(() => requestAnimationFrame(() => void playArrival(what)));
}

/** Tells the parent which commit is at the top of the view, when it is known. */
function reportTop() {
  const row = Math.floor(scrollTop / metrics.value.rowH);
  const data = cache.getRow(row);
  if (!data) return;
  const offset = scrollTop - row * metrics.value.rowH;
  if (reportedTop?.id === data.id && reportedTop.offset === offset) return;
  reportedTop = { id: data.id, offset };
  emit("update:topCommit", reportedTop);
}

let reportedRange = "";
/** Tells the parent which rows are in view (so it can say where HEAD is). */
function reportRange() {
  const total = props.meta.total;
  if (total === 0 || viewH.value === 0) return;
  const { first, last } = visibleRange();
  const key = `${first}:${last}`;
  if (key === reportedRange) return;
  reportedRange = key;
  emit("range", first, last);
}

function scheduleDraw() {
  if (frame || reloading) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    render();
  });
}

function render() {
  const el = canvas.value;
  const ctx = el?.getContext("2d");
  if (!el || !ctx || viewW.value === 0 || viewH.value === 0) return;
  const dpr = window.devicePixelRatio || 1;
  if (el.width !== Math.round(viewW.value * dpr) || el.height !== Math.round(viewH.value * dpr)) {
    el.width = Math.round(viewW.value * dpr);
    el.height = Math.round(viewH.value * dpr);
    el.style.width = `${viewW.value}px`;
    el.style.height = `${viewH.value}px`;
  }
  const pills: PillRect[] = [];
  const heads: HeadMarker[] = [];
  const drawn: DrawMarks = { stations: [], wip: null };
  draw({
    ctx,
    width: viewW.value,
    height: viewH.value,
    dpr,
    scrollTop: scrollTop + slideOffset,
    graphScrollX: scrollLeft,
    graphViewportW: graphViewportW.value,
    graphX: graphX.value,
    textX: textX.value,
    columns: columns.value,
    remoteIcon: graphSettings.remoteIcon,
    prBadges: props.prBadges,
    focusAuthor: props.focusAuthor,
    meta: props.meta,
    metrics: metrics.value,
    zoom: props.zoom,
    density: props.density,
    theme,
    getRow: (row) => cache.getRow(row),
    selectedRow: props.selected,
    compareRow: props.compareRow,
    hoverRow: hoverRow.value,
    headRow: props.headRow,
    initials: props.initials,
    highlightLane: props.highlightLane,
    matchRows: matchSet.value,
    topInset: inset.value,
    wip: props.wip,
    pills,
    heads,
    marks: drawn,
    wipRingOver: wipTurning.value,
    reveal,
    skeletonPulse: (Math.sin(performance.now() / 260) + 1) / 2,
  });
  lastPills = pills;
  pillMarks.value = pills;
  marks.value = drawn;
  // Rows still loading pulse: draw again on the next frame until they are in.
  if (drawn.skeleton && !prefersReducedMotion()) scheduleDraw();
  setHeadMarker(heads[0] ?? null);
}

function setHeadMarker(next: HeadMarker | null) {
  const now = headMarker.value;
  const same =
    now === next ||
    (now &&
      next &&
      now.x === next.x &&
      now.y === next.y &&
      now.color === next.color &&
      now.alpha === next.alpha &&
      now.rail?.from === next.rail?.from &&
      now.rail?.to === next.rail?.to);
  if (!same) headMarker.value = next;
}

/** The branch HEAD is on and the commit it points at: a change of either is a change of HEAD. */
const headKey = computed(() => {
  const head = props.meta.refs.find((ref) => ref.isHead);
  return head ? `${head.fullName}@${head.target}` : null;
});

watch(headKey, (next, previous) => {
  if (next === null || previous === null) return;
  clearTimeout(headChangeTimer);
  headChange.value++;
  headChangeTimer = setTimeout(() => (headChange.value = 0), HEAD_CHANGE_MS);
});

function onScroll() {
  const el = scroller.value;
  if (!el) return;
  scrollTop = el.scrollTop;
  scrollLeft = el.scrollLeft;
  emit("update:scrollTop", scrollTop);
  tooltip.value = null;
  reportTop();
  reportRange();
  loadVisible();
  scheduleDraw();
}

function pointerPosition(event: PointerEvent | MouseEvent) {
  const el = scroller.value;
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  // Ignore the scrollbars.
  if (x < 0 || y < 0 || x >= el.clientWidth || y >= el.clientHeight) return null;
  return { x, y };
}

function onPointerMove(event: PointerEvent) {
  const point = pointerPosition(event);
  if (!point) return onPointerLeave();
  const m = metrics.value;
  // Positions in the scrolling content, below the pinned working tree row.
  const contentY = point.y - inset.value + scrollTop;
  const row = point.y < inset.value ? null : rowAtY(contentY, props.meta.total, m);
  let next: typeof tooltip.value = null;
  if (row !== null && inGraph(point.x)) {
    const data = cache.getRow(row);
    if (data && isOnStation(point.x - graphX.value + scrollLeft, contentY, row, data.col, m)) {
      next = {
        row: data,
        x: Math.min(point.x + 14, viewW.value - 300),
        y: point.y + 16 + HEADER_H,
      };
    }
  }
  tooltip.value = next;
  if (scroller.value) {
    const laneUnder =
      next === null && inGraph(point.x) && point.y >= inset.value
        ? laneAt(point.x - graphX.value + scrollLeft, contentY, props.meta.lanes, m)
        : null;
    const onLane = laneUnder !== null;
    if ((laneUnder?.id ?? null) !== hoveredLane) {
      hoveredLane = laneUnder?.id ?? null;
      if (laneUnder && !prefersReducedMotion()) glow.value = { id: ++effectId, lane: laneUnder.id };
    }
    const onMore = lastPills.some(
      (p) =>
        p.more && point.x >= p.x && point.x <= p.x + p.w && point.y >= p.y && point.y <= p.y + p.h,
    );
    const onBadge = lastPills.find(
      (p) =>
        p.badge && point.x >= p.x && point.x <= p.x + p.w && point.y >= p.y && point.y <= p.y + p.h,
    );
    scroller.value.style.cursor = onLane || onMore || onBadge ? "pointer" : "";
    scroller.value.title = onBadge?.badge?.title ?? "";
  }
  if (row !== hoverRow.value) {
    hoverRow.value = row;
    scheduleDraw();
  }
}

/** The lane under the pointer: its glow runs once each time the pointer reaches it. */
let hoveredLane: number | null = null;

function onPointerLeave() {
  tooltip.value = null;
  hoveredLane = null;
  if (hoverRow.value !== null) {
    hoverRow.value = null;
    scheduleDraw();
  }
}

function select(row: number | null) {
  emit("update:selected", row);
  if (row === null) return;
  const data = cache.getRow(row);
  if (data) {
    pendingSelect = null;
    emit("select", data);
  } else {
    pendingSelect = row;
  }
}

function onClick(event: MouseEvent) {
  const point = pointerPosition(event);
  if (!point) return;
  const m = metrics.value;
  if (point.y < inset.value) {
    emit("laneClick", null);
    emit("wipClick");
    return;
  }
  const contentY = point.y - inset.value + scrollTop;
  const row = rowAtY(contentY, props.meta.total, m);

  // The badge of a label opens its pull request.
  const badge = lastPills.find(
    (p) =>
      p.badge && point.x >= p.x && point.x <= p.x + p.w && point.y >= p.y && point.y <= p.y + p.h,
  );
  if (badge?.badge) {
    emit("laneClick", null);
    emit("prClick", { id: badge.badge.id, x: event.clientX, y: event.clientY });
    return;
  }

  // The `+N` label lists the branches it hides.
  const more = lastPills.find(
    (p) =>
      p.more && point.x >= p.x && point.x <= p.x + p.w && point.y >= p.y && point.y <= p.y + p.h,
  );
  if (more?.more) {
    emit("laneClick", null);
    emit("moreRefs", {
      items: more.more,
      commit: cache.getRow(more.row),
      clientX: event.clientX,
      clientY: event.clientY,
    });
    return;
  }

  // A click on a lane line (not on a station) offers actions on that lane.
  if (inGraph(point.x)) {
    const data = row === null ? undefined : cache.getRow(row);
    const laneX = point.x - graphX.value + scrollLeft;
    const onStation =
      row !== null && data !== undefined && isOnStation(laneX, contentY, row, data.col, m);
    const lane = onStation ? null : laneAt(laneX, contentY, props.meta.lanes, m);
    if (lane) {
      emit("laneClick", { lane, x: point.x, y: point.y + HEADER_H });
      return;
    }
  }
  emit("laneClick", null);
  if (row === null) return;
  const data = cache.getRow(row);
  if ((event.shiftKey || event.metaKey || event.ctrlKey) && data && props.selected !== null) {
    emit("compare", data);
    return;
  }
  select(row);
}

function onContextMenu(event: MouseEvent) {
  const point = pointerPosition(event);
  if (!point || point.y < inset.value) return;
  const m = metrics.value;
  const contentY = point.y - inset.value + scrollTop;
  const row = rowAtY(contentY, props.meta.total, m);
  const where = { clientX: event.clientX, clientY: event.clientY };
  emit("laneClick", null);

  // A ref label first: its menu is about the branch or tag.
  const pill = lastPills.find(
    (p) =>
      !p.more && point.x >= p.x && point.x <= p.x + p.w && point.y >= p.y && point.y <= p.y + p.h,
  );
  if (pill) {
    emit("contextMenu", { kind: "ref", ref: pill.ref, commit: cache.getRow(pill.row), ...where });
    return;
  }
  const data = row === null ? undefined : cache.getRow(row);
  if (inGraph(point.x)) {
    const laneX = point.x - graphX.value + scrollLeft;
    const onStation =
      row !== null && data !== undefined && isOnStation(laneX, contentY, row, data.col, m);
    const lane = onStation ? null : laneAt(laneX, contentY, props.meta.lanes, m);
    if (lane) {
      emit("contextMenu", { kind: "lane", lane, ...where });
      return;
    }
  }
  if (row !== null && data) {
    select(row);
    emit("contextMenu", { kind: "commit", commit: data, ...where });
  }
}

function onDoubleClick(event: MouseEvent) {
  const point = pointerPosition(event);
  if (!point || point.y < inset.value) return;
  const pill = lastPills.find(
    (p) =>
      !p.more && point.x >= p.x && point.x <= p.x + p.w && point.y >= p.y && point.y <= p.y + p.h,
  );
  if (pill) {
    const commit = cache.getRow(pill.row);
    if (commit) emit("activate", { commit, ref: pill.ref });
    return;
  }
  const row = rowAtY(point.y - inset.value + scrollTop, props.meta.total, metrics.value);
  const commit = row === null ? undefined : cache.getRow(row);
  if (commit) emit("activate", { commit, ref: null });
}

function scrollToRow(row: number) {
  const el = scroller.value;
  if (!el) return;
  const m = metrics.value;
  const top = rowTop(row, m);
  if (top < el.scrollTop) el.scrollTop = top;
  else if (top + m.rowH > el.scrollTop + el.clientHeight - inset.value) {
    el.scrollTop = top + m.rowH - (el.clientHeight - inset.value);
  }
}

/**
 * Selects a row and scrolls it to the middle of the view. With `animate` (the default) the view
 * glides there and the commit sends a wave, so the eye finds it.
 */
function focusRow(row: number, { animate: animated = true }: { animate?: boolean } = {}) {
  const el = scroller.value;
  if (!el || row < 0 || row >= props.meta.total) return;
  const m = metrics.value;
  const top = Math.max(0, rowTop(row, m) - (el.clientHeight - inset.value - m.rowH) / 2);
  select(row);
  if (!animated || prefersReducedMotion()) {
    el.scrollTop = top;
    return;
  }
  // Far away: jump close first, so the glide stays short.
  const near = 12 * m.rowH;
  if (Math.abs(top - el.scrollTop) > 3 * near) {
    el.scrollTop = top + (top > el.scrollTop ? -near : near);
  }
  let landed = false;
  const land = () => {
    if (landed) return;
    landed = true;
    addEffect(flashes, { row }, 1500);
    ring(row);
  };
  if (Math.abs(el.scrollTop - top) < 1) {
    land();
    return;
  }
  el.addEventListener("scrollend", land, { once: true });
  later(900, land);
  el.scrollTo({ top, behavior: "smooth" });
}

function onKeydown(event: KeyboardEvent) {
  const total = props.meta.total;
  if (total === 0) return;
  const page = Math.max(1, Math.floor((viewH.value - inset.value) / metrics.value.rowH) - 1);
  const current = props.selected ?? -1;
  const target: Record<string, number> = {
    ArrowDown: current + 1,
    ArrowUp: current - 1,
    PageDown: current + page,
    PageUp: current - page,
    Home: 0,
    End: total - 1,
  };
  if (!(event.key in target)) return;
  event.preventDefault();
  const row = Math.min(total - 1, Math.max(0, target[event.key]));
  select(row);
  scrollToRow(row);
}

/** The commit under the pointer when a zoom starts, kept under it while the picture grows. */
let zoomAnchor: { row: number; y: number } | null = null;

function onWheel(event: WheelEvent) {
  // Ctrl/Cmd + wheel (or trackpad pinch) zooms the graph, around the pointer.
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  // A wheel click is a big delta, a pinch a small one: both give a smooth change.
  const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
  zoomTo(
    props.zoom * Math.exp(-Math.max(-60, Math.min(60, delta)) * 0.01),
    pointerPosition(event) ?? undefined,
  );
}

/** Sets the zoom, keeping the commit at the middle of the view (or under `at`) in place. */
function zoomTo(value: number, at?: { x: number; y: number }) {
  const next = clampZoom(value);
  if (next === props.zoom) return;
  const y = at?.y ?? viewH.value / 2;
  zoomAnchor ??= { row: (y - inset.value + scrollTop) / metrics.value.rowH, y };
  emit("update:zoom", next);
}

const ZOOM_STEP = 0.1;
const zoomPercent = computed(() => Math.round(props.zoom * 100));

// A pinch on a trackpad reaches WebKit (macOS) as gesture events, not as a wheel with Ctrl.
interface PinchEvent extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}
let pinchFrom = 1;
function onPinchStart(event: Event) {
  event.preventDefault();
  pinchFrom = props.zoom;
}
function onPinchEnd(event: Event) {
  event.preventDefault();
}
function onPinch(event: Event) {
  event.preventDefault();
  const pinch = event as PinchEvent;
  const point = pointerPosition({ clientX: pinch.clientX, clientY: pinch.clientY } as MouseEvent);
  zoomTo(pinchFrom * pinch.scale, point ?? undefined);
}

let resizeObserver: ResizeObserver | undefined;
let themeObserver: MutationObserver | undefined;

onMounted(() => {
  const el = scroller.value;
  if (!el) return;
  resizeObserver = new ResizeObserver(() => {
    viewW.value = el.clientWidth;
    viewH.value = el.clientHeight;
    reportRange();
    loadVisible();
    scheduleDraw();
  });
  resizeObserver.observe(el);
  // The canvas draws with the interface font: once it has loaded, draw again with it.
  void document.fonts?.ready.then(() => scheduleDraw());
  el.addEventListener("gesturestart", onPinchStart);
  el.addEventListener("gesturechange", onPinch);
  el.addEventListener("gestureend", onPinchEnd);
  if (props.initialScrollTop > 0) {
    el.scrollTop = props.initialScrollTop;
    scrollTop = el.scrollTop;
  }
  themeObserver = new MutationObserver(() => {
    theme = readTheme();
    scheduleDraw();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style"],
  });
});

onBeforeUnmount(() => {
  const el = scroller.value;
  el?.removeEventListener("gesturestart", onPinchStart);
  el?.removeEventListener("gesturechange", onPinch);
  el?.removeEventListener("gestureend", onPinchEnd);
  resizeObserver?.disconnect();
  themeObserver?.disconnect();
  if (frame) cancelAnimationFrame(frame);
  clearTimeout(reloadTimer);
  clearTimeout(headChangeTimer);
  for (const stop of stoppers) stop();
  for (const timer of timers) clearTimeout(timer);
});

// A new graph: forget loaded rows and go back to the top.
watch(
  () => props.meta,
  async (_, before) => {
    const anchor = props.anchor;
    // A refresh: remember what was there, to animate what changed once the new rows are in.
    arrival = anchor
      ? {
          topId: scrollTop === 0 ? (cache.getRow(0)?.id ?? null) : null,
          refsBefore: before.refs,
          shots: snapshotRemoteLabels(),
        }
      : null;
    cache.reset();
    pendingSelect = null;
    hoverRow.value = null;
    tooltip.value = null;
    reportedTop = null;
    reportedRange = "";
    if (anchor) {
      // A refresh: stay where we were, and keep the old picture until the new rows arrive.
      reloading = true;
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(endReload, 1500);
      await nextTick();
      if (scroller.value) {
        scroller.value.scrollTop = anchor.row * metrics.value.rowH + anchor.offset;
        scrollTop = scroller.value.scrollTop;
      }
      loadVisible();
      reportRange();
      return;
    }
    await nextTick();
    if (scroller.value) {
      scroller.value.scrollTop = 0;
      scroller.value.scrollLeft = 0;
    }
    scrollTop = 0;
    scrollLeft = 0;
    loadVisible();
    reportRange();
    scheduleDraw();
  },
);

// Density, size of the stations or zoom change: keep the same commit where it was (under the
// pointer for a zoom, at the top of the view otherwise).
watch(
  () => [props.density, props.initials, props.zoom] as const,
  async (_, [previousDensity, previousInitials, previousZoom]) => {
    const before = scaleMetrics(metricsFor(previousDensity, previousInitials), previousZoom);
    const anchor = zoomAnchor;
    zoomAnchor = null;
    const topRow = scrollTop / before.rowH;
    const oldWidth = graphContentWidth(props.meta.maxCols, before);
    await nextTick();
    const el = scroller.value;
    if (el) {
      el.scrollTop = anchor
        ? Math.max(0, anchor.row * metrics.value.rowH + inset.value - anchor.y)
        : topRow * metrics.value.rowH;
      // The lanes grew or shrank: keep the same place in them.
      if (oldWidth > 0) el.scrollLeft = (scrollLeft / oldWidth) * graphContentW.value;
    }
    scrollTop = el?.scrollTop ?? 0;
    scrollLeft = el?.scrollLeft ?? 0;
    loadVisible();
    reportRange();
    scheduleDraw();
  },
);

watch(
  () => [
    props.selected,
    props.compareRow,
    props.highlightLane,
    props.matches,
    props.wip,
    graphViewportW.value,
    graphX.value,
    textX.value,
    columns.value,
    graphSettings.remoteIcons.value,
    props.prBadges,
    props.focusAuthor,
    wipTurning.value,
  ],
  scheduleDraw,
);

type Handle = "refs" | "graph";

/** Drags the divider between two columns. */
function startResize(handle: Handle, event: PointerEvent) {
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture(event.pointerId);
  const startX = event.clientX;
  const startRefs = graphX.value;
  const startGraph = graphViewportW.value;
  const move = (e: PointerEvent) => {
    const delta = e.clientX - startX;
    if (handle === "refs") {
      graphSettings.setRefsWidth(
        Math.min(startRefs + delta, viewW.value - MESSAGE_MIN_W - GRAPH_WIDTH_MIN),
      );
    } else {
      graphSettings.setGraphWidth(startGraph + delta);
    }
  };
  const stop = () => {
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", stop);
    target.removeEventListener("pointercancel", stop);
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", stop);
  target.addEventListener("pointercancel", stop);
}

function resizeByKey(handle: Handle, event: KeyboardEvent) {
  const step = event.key === "ArrowLeft" ? -10 : event.key === "ArrowRight" ? 10 : 0;
  if (step === 0) return;
  event.preventDefault();
  if (handle === "refs") graphSettings.setRefsWidth(graphX.value + step);
  else graphSettings.setGraphWidth(graphViewportW.value + step);
}

/** Double click: the lane area fits the graph again (the labels go back to their usual width). */
function resetResize(handle: Handle) {
  if (handle === "refs") graphSettings.setRefsWidth(REFS_WIDTH.initial);
  else graphSettings.setGraphWidth(null);
}

defineExpose({ scrollToRow, focusRow });

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
</script>

<template>
  <div class="relative flex h-full w-full flex-col overflow-hidden">
    <div
      class="text-muted-foreground bg-muted relative shrink-0 border-b text-[11px] font-semibold tracking-[0.06em] uppercase select-none"
      :style="{ height: `${HEADER_H}px` }"
    >
      <span class="absolute top-0 flex h-full items-center pl-2" :style="{ left: '0px' }">
        Branch / tag
      </span>
      <span class="absolute top-0 flex h-full items-center pl-2" :style="{ left: `${graphX}px` }">
        Graph
      </span>
      <span
        class="absolute top-0 flex h-full items-center pl-2"
        :style="{ left: `${textX - 12}px` }"
      >
        Commit message
      </span>
      <div
        v-for="handle in ['refs', 'graph'] as const"
        :key="handle"
        class="hover:bg-ring/50 focus-visible:bg-ring/50 absolute top-0 z-10 h-full w-1.5 -translate-x-1/2 cursor-col-resize"
        :style="{ left: `${handle === 'refs' ? graphX : graphX + graphViewportW}px` }"
        role="separator"
        aria-orientation="vertical"
        :aria-label="handle === 'refs' ? 'Resize the branch column' : 'Resize the graph column'"
        tabindex="0"
        @pointerdown.prevent="startResize(handle, $event)"
        @keydown="resizeByKey(handle, $event)"
        @dblclick="resetResize(handle)"
      />
    </div>
    <div
      ref="scroller"
      class="min-h-0 w-full flex-1 overflow-auto outline-none"
      tabindex="0"
      role="listbox"
      aria-label="Commit graph"
      @scroll.passive="onScroll"
      @pointermove="onPointerMove"
      @pointerleave="onPointerLeave"
      @click="onClick"
      @dblclick="onDoubleClick"
      @contextmenu.prevent="onContextMenu"
      @keydown="onKeydown"
      @wheel="onWheel"
    >
      <div class="sticky top-0 left-0 h-0 w-0">
        <canvas ref="canvas" class="absolute top-0 left-0 block" />
        <!-- Animations over the canvas: the rows, then the lane area, then the working tree. -->
        <div
          class="pointer-events-none absolute left-0 overflow-hidden"
          :style="{
            top: `${inset}px`,
            width: `${viewW}px`,
            height: `${Math.max(0, viewH - inset)}px`,
          }"
          aria-hidden="true"
        >
          <div
            v-for="flash in flashes"
            :key="flash.id"
            class="fx-flash"
            :style="{
              top: `${rowY(flash.row)}px`,
              height: `${metrics.rowH}px`,
              background: rowColor(flash.row),
            }"
          />
          <img
            v-for="ghost in ghosts"
            :key="ghost.id"
            class="fx-ghost"
            :src="ghost.url"
            alt=""
            :style="{
              left: `${ghost.x}px`,
              top: `${ghost.y - inset}px`,
              width: `${ghost.w}px`,
              height: `${ghost.h}px`,
              '--dx': `${ghost.dx}px`,
              '--dy': `${ghost.dy}px`,
            }"
          />
          <div
            v-for="pulse in pulseRects"
            :key="pulse.id"
            class="fx-pulse"
            :style="{
              left: `${pulse.x}px`,
              top: `${pulse.y - inset}px`,
              width: `${pulse.w}px`,
              height: `${pulse.h}px`,
            }"
          />
        </div>
        <div
          class="pointer-events-none absolute overflow-hidden"
          :style="{
            top: `${inset}px`,
            left: `${graphX}px`,
            width: `${graphViewportW}px`,
            height: `${Math.max(0, viewH - inset)}px`,
            '--fx-scale': zoom,
          }"
          aria-hidden="true"
        >
          <div
            v-if="trainSpan"
            class="fx-train"
            :style="{
              left: `${trainSpan.x}px`,
              top: `${trainSpan.top}px`,
              height: `${trainSpan.bottom - trainSpan.top}px`,
              width: `${trainSpan.w}px`,
              '--fx-color': trainSpan.color,
            }"
          />
          <div
            v-if="glowSpan && glowSpan.x !== undefined"
            :key="glowSpan.id"
            class="fx-glow"
            :style="{
              left: `${glowSpan.x}px`,
              top: `${glowSpan.top}px`,
              height: `${(glowSpan.bottom ?? 0) - (glowSpan.top ?? 0)}px`,
              width: `${glowSpan.w}px`,
              '--fx-color': glowSpan.color,
            }"
          />
          <template v-for="wave in rings" :key="wave.id">
            <div
              v-if="stationAt.get(wave.row)"
              class="fx-ring"
              :style="{
                left: `${stationAt.get(wave.row)!.x - graphX}px`,
                top: `${stationAt.get(wave.row)!.y - inset}px`,
                width: `${stationAt.get(wave.row)!.r * 2}px`,
                height: `${stationAt.get(wave.row)!.r * 2}px`,
                '--fx-color': stationAt.get(wave.row)!.color,
              }"
            />
          </template>
          <div
            v-if="signal"
            class="fx-signal"
            :style="{
              left: `${signal.x - graphX}px`,
              top: `${signal.y - inset}px`,
              width: `${signal.r * 2}px`,
              height: `${signal.r * 2}px`,
            }"
          >
            <i />
          </div>
        </div>
        <div
          v-if="scrollMarks.length"
          class="pointer-events-none absolute"
          :style="{
            top: `${inset}px`,
            left: `${viewW - 10}px`,
            width: '10px',
            height: `${Math.max(0, viewH - inset)}px`,
          }"
        >
          <button
            v-for="mark in scrollMarks"
            :key="`${mark.kind}:${mark.row}`"
            type="button"
            class="scroll-mark pointer-events-auto"
            :class="`scroll-mark-${mark.kind}`"
            :style="{
              top: `${mark.y}px`,
              ...(mark.kind === 'head' ? { background: headLaneColor } : {}),
            }"
            :title="mark.title"
            :aria-label="`Go to ${mark.title}`"
            tabindex="-1"
            @click.stop="focusRow(mark.row)"
            @pointerdown.stop
          />
        </div>
        <div
          v-if="wipTurning && marks.wip"
          class="pointer-events-none absolute top-0 overflow-hidden"
          :style="{ left: `${graphX}px`, width: `${graphViewportW}px`, height: `${inset}px` }"
          aria-hidden="true"
        >
          <svg
            class="fx-wip"
            :style="{
              left: `${marks.wip.x - graphX}px`,
              top: `${marks.wip.y}px`,
            }"
            :width="(marks.wip.r + marks.wip.lineW) * 2"
            :height="(marks.wip.r + marks.wip.lineW) * 2"
          >
            <circle
              :cx="marks.wip.r + marks.wip.lineW"
              :cy="marks.wip.r + marks.wip.lineW"
              :r="marks.wip.r"
              fill="none"
              :stroke="marks.wip.color"
              :stroke-width="marks.wip.lineW"
              stroke-dasharray="3 3"
            />
          </svg>
        </div>
        <div
          v-if="headMarker"
          class="head-layer pointer-events-none absolute overflow-hidden"
          :style="{
            top: `${inset}px`,
            left: `${HEAD_BAR_W * zoom}px`,
            width: `${Math.max(0, viewW - HEAD_BAR_W * zoom)}px`,
            height: `${Math.max(0, viewH - inset)}px`,
            opacity: headMarker.alpha,
            '--head-color': headMarker.color,
            '--head-scale': zoom,
          }"
          aria-hidden="true"
        >
          <div :key="headChange" class="contents" :data-state="headState">
            <div
              v-if="headMarker.rail"
              class="head-rail"
              :style="{
                left: `${headMarker.rail.from - HEAD_BAR_W * zoom}px`,
                top: `${headMarker.y - inset}px`,
                width: `${headMarker.rail.to - headMarker.rail.from}px`,
                '--rail-length': `${headMarker.rail.to - headMarker.rail.from}px`,
              }"
            />
            <div
              class="head-dot"
              :style="{
                left: `${headMarker.x - HEAD_BAR_W * zoom}px`,
                top: `${headMarker.y - inset}px`,
              }"
            >
              <i class="head-halo" />
              <i class="head-wave" />
              <i class="head-core" />
            </div>
          </div>
        </div>
      </div>
      <div :style="{ height: `${contentH}px`, width: `${spacerW}px` }" />
    </div>

    <div
      class="bg-popover/95 text-popover-foreground absolute right-3 bottom-2 z-10 flex items-center gap-0.5 rounded-full border px-1 py-0.5 text-[11px] shadow-popover backdrop-blur"
      role="group"
      aria-label="Zoom"
      @pointerdown.stop
      @click.stop
      @dblclick.stop
      @wheel.stop
    >
      <button
        class="hover:bg-accent disabled:text-muted-foreground rounded-full p-0.5 disabled:opacity-50"
        type="button"
        title="Zoom out"
        aria-label="Zoom out"
        :disabled="zoom <= ZOOM.min"
        @click="zoomTo(zoom - ZOOM_STEP)"
      >
        <Minus class="size-3" />
      </button>
      <input
        type="range"
        class="zoom-range w-20 cursor-pointer"
        :min="ZOOM.min * 100"
        :max="ZOOM.max * 100"
        step="5"
        :value="zoomPercent"
        aria-label="Zoom level"
        :aria-valuetext="`${zoomPercent}%`"
        @input="zoomTo(Number(($event.target as HTMLInputElement).value) / 100)"
      />
      <button
        class="hover:bg-accent rounded-full p-0.5 disabled:opacity-50"
        type="button"
        title="Zoom in"
        aria-label="Zoom in"
        :disabled="zoom >= ZOOM.max"
        @click="zoomTo(zoom + ZOOM_STEP)"
      >
        <Plus class="size-3" />
      </button>
      <button
        class="hover:bg-accent min-w-9 rounded-full px-1 py-px text-[11px] font-medium tabular-nums"
        type="button"
        :title="zoom === 1 ? 'Zoom is at 100%' : 'Reset the zoom to 100%'"
        :aria-label="`Zoom ${zoomPercent}%, reset to 100%`"
        @click="zoomTo(1)"
      >
        {{ zoomPercent }}%
      </button>
    </div>

    <div
      v-if="tooltip"
      class="bg-popover text-popover-foreground pointer-events-none absolute z-10 w-72 rounded-md border p-2.5 text-xs shadow-popover"
      :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
    >
      <p class="mb-1 text-sm leading-snug font-medium break-words">{{ tooltip.row.summary }}</p>
      <p class="text-muted-foreground font-mono">{{ tooltip.row.id.slice(0, 10) }}</p>
      <p class="text-muted-foreground">
        {{ tooltip.row.author }} · {{ dateFormat.format(new Date(tooltip.row.time * 1000)) }}
      </p>
      <p v-if="tooltip.row.parents.length > 1" class="text-muted-foreground">
        Merge of {{ tooltip.row.parents.length }} parents
      </p>
    </div>
  </div>
</template>

<style scoped>
/* The "you are here" dot of HEAD: a slow wave, quicker on hover, and a train along the line to
   the station after a change of HEAD. Sizes follow the zoom of the graph. */
.head-dot {
  position: absolute;
  width: 0;
  height: 0;
}
.head-dot > i {
  position: absolute;
  left: 0;
  top: 0;
  border-radius: 50%;
  translate: -50% -50%;
  background: var(--head-color);
}
.head-core {
  width: calc(6.4px * var(--head-scale));
  height: calc(6.4px * var(--head-scale));
}
.head-halo {
  width: calc(12px * var(--head-scale));
  height: calc(12px * var(--head-scale));
  opacity: 0.3;
}
.head-dot > .head-wave {
  width: calc(12px * var(--head-scale));
  height: calc(12px * var(--head-scale));
  background: none;
  border: calc(1.5px * var(--head-scale)) solid var(--head-color);
  opacity: 0;
}
.head-rail {
  position: absolute;
  height: calc(2px * var(--head-scale));
  translate: 0 -50%;
  overflow: hidden;
}
.head-rail::after {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  width: calc(36px * var(--head-scale));
  height: 100%;
  border-radius: 2px;
  translate: -100% 0;
  opacity: 0;
  background: linear-gradient(
    90deg,
    transparent,
    color-mix(in oklab, var(--head-color) 30%, white)
  );
}
[data-state="idle"] .head-wave {
  animation: head-wave 3s ease-out infinite;
}
[data-state="hover"] .head-wave {
  animation: head-wave 2.2s ease-out infinite;
}
[data-state="change"] .head-wave {
  animation: head-wave 2.2s ease-out 2;
}
[data-state="change"] .head-rail::after {
  animation: head-train 1.6s cubic-bezier(0.4, 0, 0.3, 1) 1;
}
@keyframes head-wave {
  0% {
    scale: 1;
    opacity: 0.7;
  }
  70%,
  100% {
    scale: 2.4;
    opacity: 0;
  }
}
@keyframes head-train {
  0% {
    translate: -100% 0;
    opacity: 0;
  }
  10%,
  75% {
    opacity: 1;
  }
  85%,
  100% {
    translate: var(--rail-length) 0;
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .head-wave,
  .head-rail::after {
    animation: none !important;
  }
}

/* Marks along the scrollbar. */
.scroll-mark {
  position: absolute;
  right: 2px;
  width: 6px;
  height: 3px;
  border-radius: 2px;
  cursor: pointer;
}
.scroll-mark:hover {
  width: 10px;
  right: 0;
}
.scroll-mark-head {
  height: 4px;
  width: 8px;
  right: 1px;
}
.scroll-mark-selected {
  background: var(--foreground);
  height: 2px;
}
.scroll-mark-match {
  background: var(--status-modified);
}
.scroll-mark-tip {
  background: var(--muted-foreground);
  opacity: 0.6;
  height: 2px;
  width: 4px;
}

/* ---- Animations of the graph (sizes follow its zoom through --fx-scale) ---- */
.fx-flash {
  position: absolute;
  left: 0;
  right: 0;
  opacity: 0;
  animation: fx-flash 1.4s ease-out;
}
@keyframes fx-flash {
  0% {
    opacity: 0.3;
  }
  100% {
    opacity: 0;
  }
}
.fx-ring {
  position: absolute;
  translate: -50% -50%;
  border-radius: 50%;
  border: calc(1.5px * var(--fx-scale)) solid var(--fx-color);
  opacity: 0;
  animation: fx-ring 1.6s ease-out 2;
}
@keyframes fx-ring {
  0% {
    scale: 1;
    opacity: 0.8;
  }
  70%,
  100% {
    scale: 2.4;
    opacity: 0;
  }
}
.fx-ghost {
  position: absolute;
  animation: fx-ghost 0.75s cubic-bezier(0.45, 0, 0.2, 1) forwards;
}
@keyframes fx-ghost {
  85% {
    opacity: 1;
  }
  100% {
    translate: var(--dx) var(--dy);
    opacity: 0;
  }
}
.fx-pulse {
  position: absolute;
  border-radius: 999px;
  border: 1.5px solid var(--foreground);
  opacity: 0;
  animation: fx-pulse 1.1s ease-out 2;
}
@keyframes fx-pulse {
  0% {
    scale: 1;
    opacity: 0.7;
  }
  80%,
  100% {
    scale: 1.25 1.8;
    opacity: 0;
  }
}
.fx-glow {
  position: absolute;
  translate: -50% 0;
  overflow: hidden;
  border-radius: 999px;
}
.fx-glow::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  height: calc(40px * var(--fx-scale));
  top: 100%;
  border-radius: 999px;
  background: linear-gradient(
    0deg,
    transparent,
    color-mix(in oklab, var(--fx-color) 35%, white),
    transparent
  );
  animation: fx-glow 1s cubic-bezier(0.4, 0, 0.3, 1) forwards;
}
@keyframes fx-glow {
  to {
    top: calc(-40px * var(--fx-scale));
  }
}
.fx-train {
  position: absolute;
  translate: -50% 0;
  border-radius: 999px;
  background: repeating-linear-gradient(
    0deg,
    transparent 0 calc(60px * var(--fx-scale)),
    color-mix(in oklab, var(--fx-color) 30%, white) calc(60px * var(--fx-scale))
      calc(72px * var(--fx-scale))
  );
  animation: fx-train 1.2s linear infinite;
}
@keyframes fx-train {
  from {
    background-position-y: 0;
  }
  to {
    background-position-y: calc(-72px * var(--fx-scale));
  }
}
.fx-signal {
  position: absolute;
  translate: -50% -50%;
  border-radius: 50%;
  background: var(--status-modified);
  animation: fx-blink 1.1s steps(2, jump-none) infinite;
}
.fx-signal > i {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: calc(1.5px * var(--fx-scale)) solid var(--status-modified);
  animation: fx-ring 1.1s ease-out infinite;
}
@keyframes fx-blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.35;
  }
}
.fx-wip {
  position: absolute;
  translate: -50% -50%;
  animation: fx-spin 8s linear infinite;
}
@keyframes fx-spin {
  to {
    rotate: 360deg;
  }
}
@media (prefers-reduced-motion: reduce) {
  .fx-flash,
  .fx-ring,
  .fx-ghost,
  .fx-pulse,
  .fx-glow::after,
  .fx-train,
  .fx-signal,
  .fx-signal > i,
  .fx-wip {
    animation: none !important;
  }
}

/* The native slider is tall and its look depends on the platform: a thin track and a small thumb. */
.zoom-range {
  appearance: none;
  height: 12px;
  background: transparent;
  margin: 0;
}
.zoom-range::-webkit-slider-runnable-track {
  height: 3px;
  border-radius: 2px;
  background: color-mix(in oklab, currentColor 22%, transparent);
}
.zoom-range::-webkit-slider-thumb {
  appearance: none;
  width: 10px;
  height: 10px;
  margin-top: -3.5px;
  border-radius: 50%;
  border: 0;
  background: var(--color-foreground);
}
.zoom-range::-moz-range-track {
  height: 3px;
  border-radius: 2px;
  background: color-mix(in oklab, currentColor 22%, transparent);
}
.zoom-range::-moz-range-thumb {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 0;
  background: var(--color-foreground);
}
.zoom-range:focus-visible {
  outline: 2px solid var(--color-ring);
  outline-offset: 2px;
  border-radius: 2px;
}
</style>
