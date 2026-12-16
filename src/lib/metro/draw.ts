import type { GraphMeta, GraphRow, Lane, RefInfo } from "@/lib/api";
import { connectorPath, laneVerticalRange, visibleRows } from "./geometry";
import type { PrBadge } from "../prStatus";
import { drawIcon, type IconName } from "./icons";
import {
  colX,
  type Density,
  type Metrics,
  rowCenterY,
  rowHeight,
  rowTop,
  unscaleMetrics,
} from "./metrics";
import { contrastText, laneColor, type Palette } from "./palette";
import { contrastRatio } from "@/lib/theme/types";
import { initialsOf, isDarkBackground, personColor, personKey } from "./people";
import { groupRefs, type RefGroup } from "./refGroups";

export interface Theme {
  /** The ground of the graph (the `card` color of the theme). */
  background: string;
  foreground: string;
  muted: string;
  /** What is yours, now: the selected working tree row. */
  brand: string;
  /** The ground of the selected row. */
  brandSubtle: string;
  /** For the search matches. */
  highlight: string;
  palette: Palette;
  /** Values of CSS variables a color may name (`var(--status-added)`), see `resolveColor`. */
  vars?: Readonly<Record<string, string>>;
}

/** The text color of the labels of the dark theme (the `night` of the brand). */
const NIGHT = "#12162e";

/** A color the canvas can draw with: a `var(--name)` is looked up in the theme. */
export function resolveColor(color: string, theme: Theme): string {
  const match = /^var\((--[\w-]+)\)$/.exec(color);
  if (!match) return color;
  return theme.vars?.[match[1]] ?? theme.foreground;
}

export interface DrawInput {
  ctx: CanvasRenderingContext2D;
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
  dpr: number;
  scrollTop: number;
  /** Horizontal offset of the lane area (it scrolls on its own, the text does not). */
  graphScrollX: number;
  graphViewportW: number;
  /** Left edge of the lane area: the column of branch labels is to its left. */
  graphX: number;
  textX: number;
  /** Zoom of the whole picture; every size above is in screen pixels, already zoomed. */
  zoom?: number;
  meta: GraphMeta;
  metrics: Metrics;
  density: Density;
  theme: Theme;
  getRow: (row: number) => GraphRow | undefined;
  selectedRow: number | null;
  /** The commit the selected one is compared with: tinted, with a hollow bar. */
  compareRow?: number | null;
  hoverRow: number | null;
  /** The commit HEAD points at: its row is tinted so the current position is always visible. */
  headRow: number | null;

  /** Lane drawn in full while the others fade; `null` for no highlight. */
  highlightLane: number | null;
  /** The author whose commits stay in full while the others fade (`personKey`), or `null`. */
  focusAuthor?: string | null;
  /** Rows matching the current search, tinted. */
  matchRows: ReadonlySet<number>;
  /** Height of the pinned working tree row at the top; the graph scrolls below it. */
  topInset: number;
  /** The working tree row (pinned at the top), `null` for none. */
  wip: WipRow | null;
  /** Draw the initials of the author in the stations, in a color per person. */
  initials: boolean;
  /** Columns shown to the right of the commit message. */
  columns: { author: boolean; date: boolean; sha: boolean };
  /** The icon of a remote, by name. */
  remoteIcon: (remote: string) => IconName;
  /** The pull request badge of each branch, by branch name. */
  prBadges?: ReadonlyMap<string, PrBadge>;
  /** Receives the position of every ref label drawn (for right-click hit testing). */
  pills?: PillRect[];
  /**
   * Receives the "you are here" dot of the HEAD label, which is then left for the caller to
   * draw (animated, over the canvas). Without it the dot is drawn on the canvas.
   */
  heads?: HeadMarker[];
  /** Receives where the stations and the working tree circle were drawn (screen positions). */
  marks?: DrawMarks;
  /** The working tree circle is drawn over the canvas (it turns): leave its dashed ring out. */
  wipRingOver?: boolean;
  /**
   * A lane that leaves the commit of `row` (a merged branch) is drawn up to `progress` (0 to 1),
   * from its far end toward that commit.
   */
  reveal?: { row: number; progress: number } | null;
  /** Pulse of the rows still loading (0 to 1); they are drawn as grey placeholders. */
  skeletonPulse?: number;
}

/** A station as drawn (screen position). */
export interface StationMark {
  row: number;
  x: number;
  y: number;
  r: number;
  color: string;
}

/** Where things were drawn, for the animations over the canvas (screen positions). */
export interface DrawMarks {
  stations: StationMark[];
  /** The circle of the working tree row. */
  wip: { x: number; y: number; r: number; lineW: number; color: string } | null;
  /** Rows still loading were drawn as placeholders (their pulse needs more frames). */
  skeleton?: boolean;
}

/** The "you are here" dot of the HEAD label (screen position), and the line to its station. */
export interface HeadMarker {
  x: number;
  y: number;
  color: string;
  /** Opacity of the row (it fades with a highlight). */
  alpha: number;
  /** The line from the labels to the station; `null` when there is none in view. */
  rail: { from: number; to: number } | null;
}

/** Whether a commit is in full: on the highlighted lane and by the focused author. */
function inFocus(input: DrawInput, data: GraphRow): boolean {
  if (input.highlightLane !== null && data.lane !== input.highlightLane) return false;
  return !input.focusAuthor || personKey(data.author) === input.focusAuthor;
}

/** Where a ref label was drawn (screen position), so it can be clicked. */
export interface PillRect {
  x: number;
  y: number;
  w: number;
  h: number;
  ref: RefInfo;
  row: number;
  /** For the pull request badge of a label: the pull request it opens when clicked. */
  badge?: { id: number; title: string };
  /** For the `+N` label: the labels it stands for, to open the row when it is clicked. */
  more?: Array<{ label: string; ref: RefInfo }>;
  /** For the label that folds an opened row. */
  fold?: true;
  /** The full names of the refs the label stands for (a branch and its remote copies). */
  members?: string[];
  /** For a label whose name was cut to fit: what it says in full, for a bubble. */
  tip?: string;
}

/** The full names of the refs of a label. */
function membersOf(group: RefGroup): string[] {
  return [group.local, group.tag, group.stash, ...group.remotes.map((copy) => copy.ref)]
    .filter((ref): ref is RefInfo => ref !== null)
    .map((ref) => ref.fullName);
}

/** What a label says about where a branch is: "this computer, origin", "tag". */
export function describeGroup(group: RefGroup): string {
  const places: string[] = [];
  if (group.stash) return `${group.name} (stash)`;
  if (group.tag) places.push("tag");
  if (group.local) places.push("this computer");
  for (const { remote } of group.remotes) if (!places.includes(remote)) places.push(remote);
  return `${group.name} (${places.join(", ")})`;
}

/** The pinned row that stands for the uncommitted changes. */
export interface WipRow {
  /** Column of the lane of HEAD, where the dashed station sits. */
  col: number;
  /** Number of changed files. */
  count: number;
  selected: boolean;
  /** The changed files by state; without it the row only says how many files changed. */
  counts?: WipCounts;
}

/** Changed files of the working tree, by state (a file staged and modified again is in both). */
export interface WipCounts {
  staged: number;
  modified: number;
  untracked: number;
  conflicted: number;
}

/** The states shown in the working tree row, in order, with the color of each. */
const WIP_PARTS: Array<{ key: keyof WipCounts; label: string; color: string }> = [
  { key: "conflicted", label: "conflicted", color: "var(--destructive)" },
  { key: "staged", label: "staged", color: "var(--status-added)" },
  { key: "modified", label: "modified", color: "var(--status-modified)" },
  { key: "untracked", label: "untracked", color: "var(--status-renamed)" },
];

/** What the working tree row says: one part per state that has files. */
export function wipParts(counts: WipCounts): Array<{ text: string; short: string; color: string }> {
  return WIP_PARTS.filter(({ key }) => counts[key] > 0).map(({ key, label, color }) => ({
    text: `${counts[key]} ${label}`,
    short: `${counts[key]}`,
    color,
  }));
}

/** Opacity of what is not highlighted. */
const FADED_LANE = 0.18;
/** Lines while an author is in focus. */
const FOCUS_LANE = 0.45;
const FADED_TEXT = 0.35;

const FONT = "'Geist Variable', system-ui, -apple-system, 'Segoe UI', sans-serif";
const dateFormat = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

/** Draws the visible part of the graph: lanes, connectors, stations, and the commit text. */
export function draw(screen: DrawInput): void {
  const zoom = screen.zoom ?? 1;
  // With a zoom the picture is drawn at the size of the density on a scaled canvas, so lines,
  // stations and text all grow together.
  const input: DrawInput =
    zoom === 1
      ? screen
      : {
          ...screen,
          width: screen.width / zoom,
          height: screen.height / zoom,
          scrollTop: screen.scrollTop / zoom,
          graphScrollX: screen.graphScrollX / zoom,
          graphViewportW: screen.graphViewportW / zoom,
          graphX: screen.graphX / zoom,
          textX: screen.textX / zoom,
          topInset: screen.topInset / zoom,
          metrics: unscaleMetrics(screen.metrics, zoom),
          pills: screen.pills ? [] : undefined,
          heads: screen.heads ? [] : undefined,
          marks: screen.marks ? { stations: [], wip: null } : undefined,
        };
  paint(input, zoom);
  if (zoom !== 1 && screen.pills && input.pills) {
    for (const p of input.pills) {
      screen.pills.push({ ...p, x: p.x * zoom, y: p.y * zoom, w: p.w * zoom, h: p.h * zoom });
    }
  }
  if (zoom !== 1 && screen.marks && input.marks) {
    for (const st of input.marks.stations) {
      screen.marks.stations.push({ ...st, x: st.x * zoom, y: st.y * zoom, r: st.r * zoom });
    }
    const wip = input.marks.wip;
    screen.marks.wip = wip && {
      ...wip,
      x: wip.x * zoom,
      y: wip.y * zoom,
      r: wip.r * zoom,
      lineW: wip.lineW * zoom,
    };
  }
  if (zoom !== 1 && screen.heads && input.heads) {
    for (const h of input.heads) {
      const rail = h.rail && { from: h.rail.from * zoom, to: h.rail.to * zoom };
      screen.heads.push({ ...h, x: h.x * zoom, y: h.y * zoom, rail });
    }
  }
}

function paint(input: DrawInput, zoom: number): void {
  const { ctx, width, height, dpr, theme } = input;
  ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, height);

  // The graph is drawn below the pinned working tree row.
  const inner = input.topInset > 0 ? { ...input, height: height - input.topInset } : input;
  const range = visibleRows(inner.scrollTop, inner.height, input.meta.total, input.metrics);
  if (range) {
    ctx.save();
    if (input.topInset > 0) {
      ctx.beginPath();
      ctx.rect(0, input.topInset, width, height - input.topInset);
      ctx.clip();
      ctx.translate(0, input.topInset);
    }
    drawBands(inner, range);
    drawRefs(inner, range);
    drawLanes(inner, range);
    drawText(inner, range);
    ctx.restore();
  }
  if (input.wip) drawWipRow(input, input.wip);
}

/** The working tree row: a dashed station on the lane of HEAD, and a label. */
function drawWipRow(input: DrawInput, wip: WipRow): void {
  const { ctx, width, theme, metrics: m } = input;
  const height = input.topInset;

  // Row background (stronger when selected), with a line under it.
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, height);
  if (wip.selected) {
    ctx.fillStyle = theme.brandSubtle;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = theme.brand;
    ctx.fillRect(0, 0, 3, height);
  }
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = theme.muted;
  ctx.fillRect(0, height - 1, width, 1);
  ctx.globalAlpha = 1;

  // Station and the dashed line going down into the graph.
  ctx.save();
  ctx.beginPath();
  ctx.rect(input.graphX, 0, input.graphViewportW, height);
  ctx.clip();
  const x = input.graphX + colX(wip.col, m) - input.graphScrollX;
  const y = height / 2;
  ctx.strokeStyle = theme.foreground;
  ctx.fillStyle = theme.background;
  ctx.lineWidth = m.lineW * 0.7;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(x, y + m.stationR);
  ctx.lineTo(x, height);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, m.stationR, 0, Math.PI * 2);
  ctx.fill();
  if (!input.wipRingOver) ctx.stroke();
  ctx.restore();
  if (input.marks) {
    input.marks.wip = { x, y, r: m.stationR, lineW: m.lineW * 0.7, color: theme.foreground };
  }

  // Label.
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `600 12px ${FONT}`;
  ctx.fillStyle = theme.foreground;
  ctx.fillText("Working tree", input.textX, y);
  const start = input.textX + Math.max(92, ctx.measureText("Working tree").width + 12);
  const parts = wip.counts ? wipParts(wip.counts) : [];
  if (parts.length === 0) {
    const label =
      wip.count === 0 ? "no changes" : `${wip.count} change${wip.count === 1 ? "" : "s"}`;
    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(label, start, y);
    return;
  }
  // One tinted label per state: a dot and the count, in the color of that state. When the full
  // labels do not fit, only the counts are shown.
  ctx.font = `600 11px ${FONT}`;
  const h = Math.min(18, height - 8);
  const widthOf = (text: string) => 8 + 6 + 5 + ctx.measureText(text).width + 8;
  const fullWidth = parts.reduce((sum, part) => sum + widthOf(part.text) + 6, 0);
  const compact = start + fullWidth > input.width - 8;
  let px = start;
  for (const part of parts) {
    const color = resolveColor(part.color, theme);
    const text = compact ? part.short : part.text;
    const w = widthOf(text);
    if (px + w > input.width - 8) break;
    ctx.beginPath();
    ctx.roundRect(px, y - h / 2, w, h, h / 2);
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(px + 8 + 3, y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(text, px + 8 + 6 + 5, y + 0.5);
    px += w + 6;
  }
}

type Range = { first: number; last: number };

function drawBands(input: DrawInput, range: Range): void {
  const { ctx, width, theme, metrics: m, scrollTop } = input;
  const band = (row: number | null, alpha: number) => {
    if (row === null || row < range.first || row > range.last) return;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = theme.foreground;
    ctx.fillRect(0, rowTop(row, m) - scrollTop, width, rowHeight(row, m));
    ctx.globalAlpha = 1;
  };
  // Every row is tinted in the color of its branch, faintly, to follow a line across the page.
  for (let row = range.first; row <= range.last; row++) {
    const data = input.getRow(row);
    const lane = data ? input.meta.lanes[data.lane] : undefined;
    if (!lane) continue;
    const faded = data !== undefined && !inFocus(input, data);
    ctx.globalAlpha = faded ? 0.02 : 0.07;
    ctx.fillStyle = laneColor(theme.palette, lane.color);
    ctx.fillRect(0, rowTop(row, m) - scrollTop, width, rowHeight(row, m));
  }
  ctx.globalAlpha = 1;
  for (let row = range.first; row <= range.last; row++) {
    if (!input.matchRows.has(row)) continue;
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = theme.highlight;
    ctx.fillRect(0, rowTop(row, m) - scrollTop, width, rowHeight(row, m));
    ctx.globalAlpha = 1;
  }
  band(input.hoverRow, 0.05);
  band(input.compareRow ?? null, 0.1);
  // The selected row: a ground in the color of its branch (its bar is drawn after the one of HEAD).
  if (
    input.selectedRow !== null &&
    input.selectedRow >= range.first &&
    input.selectedRow <= range.last
  ) {
    const row = input.getRow(input.selectedRow);
    const lane = row ? input.meta.lanes[row.lane] : undefined;
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = lane ? laneColor(theme.palette, lane.color) : theme.foreground;
    ctx.fillRect(
      0,
      rowTop(input.selectedRow, m) - scrollTop,
      width,
      rowHeight(input.selectedRow, m),
    );
    ctx.globalAlpha = 1;
  }

  // Where the user is: a tinted row with a bar in the color of its branch.
  if (input.headRow !== null && input.headRow >= range.first && input.headRow <= range.last) {
    const row = input.getRow(input.headRow);
    const lane = row ? input.meta.lanes[row.lane] : undefined;
    const color = lane ? laneColor(theme.palette, lane.color) : theme.foreground;
    const y = rowTop(input.headRow, m) - scrollTop;
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = color;
    ctx.fillRect(0, y, width, rowHeight(input.headRow, m));
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.fillRect(0, y, 5, rowHeight(input.headRow, m));
  }

  if (
    input.selectedRow !== null &&
    input.selectedRow >= range.first &&
    input.selectedRow <= range.last
  ) {
    // The bar takes the color of the branch of the row, so it never clashes with the lanes.
    const row = input.getRow(input.selectedRow);
    const lane = row ? input.meta.lanes[row.lane] : undefined;
    ctx.fillStyle = lane ? laneColor(theme.palette, lane.color) : theme.foreground;
    ctx.fillRect(0, rowTop(input.selectedRow, m) - scrollTop, 3, rowHeight(input.selectedRow, m));
  }

  // The other end of a comparison: an outlined bar, so it reads apart from the selection.
  const compareRow = input.compareRow ?? null;
  if (compareRow !== null && compareRow >= range.first && compareRow <= range.last) {
    const row = input.getRow(compareRow);
    const lane = row ? input.meta.lanes[row.lane] : undefined;
    ctx.strokeStyle = lane ? laneColor(theme.palette, lane.color) : theme.foreground;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.strokeRect(
      0.5,
      rowTop(compareRow, m) - scrollTop + 0.5,
      width - 1,
      rowHeight(compareRow, m) - 1,
    );
    ctx.setLineDash([]);
  }
}

function drawLanes(input: DrawInput, range: Range): void {
  const { ctx, meta, theme, metrics: m } = input;
  ctx.save();
  ctx.beginPath();
  ctx.rect(input.graphX, 0, input.graphViewportW, input.height);
  ctx.clip();
  ctx.translate(input.graphX - input.graphScrollX, -input.scrollTop);
  ctx.lineWidth = m.lineW;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const minX = input.graphScrollX - m.colW;
  const maxX = input.graphScrollX + input.graphViewportW + m.colW;

  const highlight = input.highlightLane;
  // With a highlight, faded lanes are drawn first so the highlighted one is on top.
  const passes = highlight === null ? [true] : [false, true];
  const inPass = (laneId: number, focusedPass: boolean) =>
    highlight === null || (laneId === highlight) === focusedPass;
  // With an author in focus the lines are pale: only their commits tell where that author worked.
  const lineAlpha = input.focusAuthor ? FOCUS_LANE : 1;
  const alphaOf = (laneId: number) =>
    highlight === null || laneId === highlight ? lineAlpha : FADED_LANE;

  // A merged branch being revealed is drawn on its own, after the others.
  const reveal = input.reveal ?? null;
  const revealed = (lane: Lane | undefined) =>
    reveal !== null && !!lane && lane.forked && lane.firstRow === reveal.row;

  for (const focusedPass of passes) {
    // Straight vertical parts of the lanes.
    for (const lane of meta.lanes) {
      if (!inPass(lane.id, focusedPass) || revealed(lane)) continue;
      const vertical = laneVerticalRange(lane);
      if (!vertical || vertical.to < range.first - 1 || vertical.from > range.last + 1) continue;
      const x = colX(lane.col, m);
      if (x < minX || x > maxX) continue;
      ctx.globalAlpha = alphaOf(lane.id);
      ctx.strokeStyle = laneColor(theme.palette, lane.color);
      ctx.beginPath();
      ctx.moveTo(x, rowCenterY(Math.max(vertical.from, range.first - 1), m));
      ctx.lineTo(x, rowCenterY(Math.min(vertical.to, range.last + 1), m));
      ctx.stroke();
    }

    // Connectors where lanes fork away or join.
    for (let row = Math.max(0, range.first - 1); row <= range.last; row++) {
      const data = input.getRow(row);
      if (!data) continue;
      for (const edge of data.edges) {
        const lane = meta.lanes[edge.lane];
        if (!lane || !inPass(lane.id, focusedPass) || revealed(lane)) continue;
        const left = Math.min(colX(edge.fromCol, m), colX(edge.toCol, m));
        const right = Math.max(colX(edge.fromCol, m), colX(edge.toCol, m));
        if (right < minX || left > maxX) continue;
        ctx.globalAlpha = alphaOf(lane.id);
        ctx.strokeStyle = laneColor(theme.palette, lane.color);
        ctx.beginPath();
        for (const command of connectorPath(edge, rowCenterY(row, m), m, rowHeight(row, m))) {
          if (command[0] === "M") ctx.moveTo(command[1], command[2]);
          else if (command[0] === "L") ctx.lineTo(command[1], command[2]);
          else ctx.quadraticCurveTo(command[1], command[2], command[3], command[4]);
        }
        ctx.stroke();
      }
    }
  }

  if (reveal) drawRevealed(input, reveal, revealed, alphaOf);

  // Stations on top of the lines.
  for (let row = range.first; row <= range.last; row++) {
    const data = input.getRow(row);
    if (!data) continue;
    const x = colX(data.col, m);
    if (x < minX || x > maxX) continue;
    const lane = meta.lanes[data.lane];
    ctx.globalAlpha = inFocus(input, data) ? 1 : FADED_LANE;
    input.marks?.stations.push({
      row,
      x: x + input.graphX - input.graphScrollX,
      y: rowCenterY(row, m) - input.scrollTop + input.topInset,
      r: m.stationR,
      color: laneColor(theme.palette, lane?.color ?? null),
    });
    drawStation(
      ctx,
      x,
      rowCenterY(row, m),
      laneColor(theme.palette, lane?.color ?? null),
      data.parents.length > 1,
      isBranchTip(data),
      input,
      data.author,
    );
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

/**
 * The lanes that leave the commit of `reveal.row`, drawn from their far end up to `progress` of
 * their length: the merged branch running into its merge. The context is that of `drawLanes`.
 */
function drawRevealed(
  input: DrawInput,
  reveal: { row: number; progress: number },
  revealed: (lane: Lane | undefined) => boolean,
  alphaOf: (laneId: number) => number,
): void {
  const { ctx, meta, theme, metrics: m } = input;
  const data = input.getRow(reveal.row);
  if (!data) return;
  for (const edge of data.edges) {
    const lane = meta.lanes[edge.lane];
    if (!lane || !revealed(lane)) continue;
    const y = rowCenterY(reveal.row, m);
    const step = rowHeight(reveal.row, m);
    const path = connectorPath(edge, y, m, step);
    const vertical = laneVerticalRange(lane);
    const bottom = vertical ? rowCenterY(vertical.to, m) : y + step;
    // Length of the connector (a straight part, a quarter turn, a straight part) and of the line.
    const turn = Math.min(m.cornerR, Math.abs(colX(edge.toCol, m) - colX(edge.fromCol, m)), m.rowH);
    const connector =
      Math.abs(colX(edge.toCol, m) - colX(edge.fromCol, m)) -
      turn +
      (Math.PI / 2) * turn +
      step -
      turn;
    const length = connector + Math.max(0, bottom - (y + step));
    ctx.globalAlpha = alphaOf(lane.id);
    ctx.strokeStyle = laneColor(theme.palette, lane.color);
    ctx.setLineDash([length * reveal.progress, length + 1]);
    ctx.lineDashOffset = -length * (1 - reveal.progress);
    ctx.beginPath();
    for (const command of path) {
      if (command[0] === "M") ctx.moveTo(command[1], command[2]);
      else if (command[0] === "L") ctx.lineTo(command[1], command[2]);
      else ctx.quadraticCurveTo(command[1], command[2], command[3], command[4]);
    }
    ctx.lineTo(colX(edge.toCol, m), bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
}

/** Whether a commit is the tip of a branch (local or remote): its station is the terminus. */
function isBranchTip(data: GraphRow): boolean {
  return data.refs.some((ref) => ref.kind === "local" || ref.kind === "remote");
}

/** Traces a station: a circle, or a square with rounded corners for the tip of a branch. */
function stationPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  square: boolean,
): void {
  ctx.beginPath();
  if (square) ctx.roundRect(x - radius, y - radius, radius * 2, radius * 2, radius * 0.45);
  else ctx.arc(x, y, radius, 0, Math.PI * 2);
}

function drawStation(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  isMerge: boolean,
  isTip: boolean,
  input: DrawInput,
  author: string,
): void {
  const { theme, metrics: m } = input;
  if (isMerge) {
    // A merge is a plain dot in the color of its branch: no initials, no ring.
    ctx.fillStyle = color;
    stationPath(ctx, x, y, Math.max(3.5, m.stationR * (input.initials ? 0.45 : 0.6)), isTip);
    ctx.fill();
    return;
  }
  if (input.initials) {
    drawInitialsStation(ctx, x, y, color, isTip, input, author);
    return;
  }
  ctx.lineWidth = m.lineW * 0.7;
  ctx.fillStyle = theme.background;
  ctx.strokeStyle = color;
  stationPath(ctx, x, y, m.stationR, isTip);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = m.lineW;
}

/**
 * A station with the initials of its author on a color of their own; the ring keeps the color
 * of the branch. The tip of a branch is a square with rounded corners.
 */
function drawInitialsStation(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  lane: string,
  isTip: boolean,
  input: DrawInput,
  author: string,
): void {
  const { theme, metrics: m } = input;
  const person = personColor(author, isDarkBackground(theme.background));
  const radius = m.stationR;
  const ring = Math.max(2, m.lineW * 0.6);

  ctx.fillStyle = person.fill;
  ctx.strokeStyle = lane;
  ctx.lineWidth = ring;
  stationPath(ctx, x, y, radius - ring / 2, isTip);
  ctx.fill();
  ctx.stroke();

  ctx.font = `700 ${Math.round(radius * 0.8)}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = person.text;
  ctx.fillText(initialsOf(author), x, y + 0.5);
  ctx.textAlign = "left";
  ctx.lineWidth = m.lineW;
}

function drawText(input: DrawInput, range: Range): void {
  const { ctx, width, theme, metrics: m, density, columns } = input;
  const detailed = density === "detailed";
  const available = width - input.textX - 12;
  if (available < 60) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(input.textX - 4, 0, width - input.textX + 4, input.height);
  ctx.clip();
  ctx.textBaseline = "middle";

  for (let row = range.first; row <= range.last; row++) {
    const data = input.getRow(row);
    const centerY = rowCenterY(row, m) - input.scrollTop;
    if (!data) {
      // Rows still loading: grey bars of varied lengths, pulsing until the rows arrive.
      ctx.globalAlpha = 0.06 + 0.06 * (input.skeletonPulse ?? 0);
      ctx.fillStyle = theme.foreground;
      const bar = (x: number, w: number) => {
        ctx.beginPath();
        ctx.roundRect(x, centerY - 4, w, 8, 4);
        ctx.fill();
      };
      const right = available > 520 ? 160 : 0;
      bar(input.textX, Math.min(available - right - 12, 140 + ((row * 53) % 120)));
      if (right) bar(width - 12 - 130, 130);
      ctx.globalAlpha = 1;
      if (input.marks) input.marks.skeleton = true;
      continue;
    }
    ctx.globalAlpha = inFocus(input, data) ? 1 : FADED_TEXT;
    const summaryY = detailed ? centerY - 8 : centerY;

    // The optional columns, right-aligned: author, date, id (the id is the rightmost).
    let right = width - 12;
    if (available > 520) {
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = theme.muted;
      ctx.textAlign = "right";
      if (columns.sha) {
        ctx.fillText(data.id.slice(0, 7), right, centerY);
        right -= 64;
      }
      if (columns.date) {
        ctx.fillText(dateFormat.format(new Date(data.time * 1000)), right, centerY);
        right -= 92;
      }
      if (columns.author) {
        ctx.fillText(fitText(ctx, data.author, 130), right, centerY);
        right -= 142;
      }
      ctx.textAlign = "left";
    }

    ctx.textAlign = "left";
    ctx.font = `${detailed ? 13 : 12}px ${FONT}`;
    ctx.fillStyle = theme.foreground;
    ctx.fillText(fitText(ctx, data.summary, right - input.textX), input.textX, summaryY);

    if (detailed) {
      // Under the message: what is not already in a column.
      const parts: string[] = [];
      if (!columns.author || available <= 520) parts.push(data.author);
      if (!columns.date || available <= 520) {
        parts.push(dateFormat.format(new Date(data.time * 1000)));
      }
      if (!columns.sha || available <= 520) parts.push(data.id.slice(0, 7));
      if (parts.length > 0) {
        ctx.font = `11px ${FONT}`;
        ctx.fillStyle = theme.muted;
        ctx.fillText(fitText(ctx, parts.join(" · "), available), input.textX, centerY + 11);
      }
    }
  }
  ctx.restore();
}

/**
 * The column of branch and tag labels, each linked to its station by a line in the color of the
 * branch. Several refs on one commit are shown as far as they fit, then as `+N`.
 */
function drawRefs(input: DrawInput, range: Range): void {
  const { ctx, theme, metrics: m } = input;
  const columnW = input.graphX;
  if (columnW < 60) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, input.graphX + input.graphViewportW, input.height);
  ctx.clip();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  for (let row = range.first; row <= range.last; row++) {
    const data = input.getRow(row);
    if (!data || data.refs.length === 0) continue;
    const lane = input.meta.lanes[data.lane];
    const color = laneColor(theme.palette, lane?.color ?? null);
    const y = rowCenterY(row, m) - input.scrollTop;
    const groups = groupRefs(data.refs);
    if (groups.length === 0) continue;
    ctx.globalAlpha = inFocus(input, data) ? 1 : FADED_TEXT;

    const height = Math.min(24, Math.round(m.rowH * 0.64));
    const left = 8;
    const room = columnW - left - 8;
    // An opened row shows every label, one per line (the first one stays level with the station).
    const opened = groups.length > 1 && m.openRows?.has(row) === true;
    let x = left;
    let shown = 0;
    let head: HeadMarker | null = null;
    for (const [index, group] of groups.entries()) {
      const stacked = opened && index > 0;
      const gy = opened ? y + index * m.lineStep : y;
      let gx = stacked ? left : x;
      const hidden = groups.length - shown;
      const reserve = opened ? (index === 0 ? FOLD_W + 4 : 0) : hidden > 1 ? 34 : 0;
      // HEAD: a "you are here" dot in the color of the lane, ahead of its label.
      const dot = group.isHead ? HEAD_DOT_W : 0;
      const label = pillLayout(ctx, group, room - (gx + dot - left) - reserve, input);
      if (!opened && shown > 0 && dot + label.width > room - (gx - left) - reserve) break;
      if (group.isHead) {
        const cx = gx + HEAD_DOT_W - 9;
        if (input.heads) {
          const marker = {
            x: cx,
            y: gy + input.topInset,
            color,
            alpha: ctx.globalAlpha,
            rail: null,
          };
          input.heads.push(marker);
          if (index === 0) head = marker;
        } else {
          drawHeadDot(ctx, cx, gy, color);
        }
        gx += HEAD_DOT_W;
      }
      drawPill(ctx, group, label, gx, gy, height, color, input);
      if (label.badge) {
        // Before the label itself, so a click on the badge finds it first.
        input.pills?.push({
          x: gx + label.width - 4 - BADGE_W,
          y: gy - height / 2 + input.topInset,
          w: BADGE_W,
          h: height,
          ref: group.primary,
          row,
          badge: { id: label.badge.id, title: label.badge.title },
          members: membersOf(group),
        });
      }
      input.pills?.push({
        x: gx,
        y: gy - height / 2 + input.topInset,
        w: label.width,
        h: height,
        ref: group.primary,
        row,
        members: membersOf(group),
        tip: label.text === group.name ? undefined : describeGroup(group),
      });
      if (!stacked) x = gx + label.width + 4;
      shown++;
      if (opened && index === 0) {
        // The way back: a small label after the first one folds the row again.
        ctx.beginPath();
        ctx.roundRect(x, y - height / 2, FOLD_W, height, height / 2);
        ctx.fillStyle = theme.muted;
        ctx.globalAlpha *= 0.25;
        ctx.fill();
        ctx.globalAlpha = inFocus(input, data) ? 1 : FADED_TEXT;
        // An arrow pointing up: the labels fold back into the row.
        ctx.strokeStyle = theme.foreground;
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(x + FOLD_W / 2 - 3.5, y + 2);
        ctx.lineTo(x + FOLD_W / 2, y - 2);
        ctx.lineTo(x + FOLD_W / 2 + 3.5, y + 2);
        ctx.stroke();
        input.pills?.push({
          x,
          y: y - height / 2 + input.topInset,
          w: FOLD_W,
          h: height,
          ref: groups[0].primary,
          row,
          fold: true,
          members: [],
        });
        x += FOLD_W + 4;
      }
    }
    if (!opened && shown < groups.length) {
      const text = `+${groups.length - shown}`;
      ctx.font = `600 11px ${FONT}`;
      const w = ctx.measureText(text).width + 12;
      ctx.beginPath();
      ctx.roundRect(x, y - height / 2, w, height, height / 2);
      ctx.fillStyle = theme.muted;
      ctx.globalAlpha *= 0.25;
      ctx.fill();
      ctx.globalAlpha = inFocus(input, data) ? 1 : FADED_TEXT;
      ctx.fillStyle = theme.foreground;
      ctx.fillText(text, x + 6, y + 0.5);
      input.pills?.push({
        x,
        y: y - height / 2 + input.topInset,
        w,
        h: height,
        ref: groups[shown].primary,
        row,
        more: groups.slice(shown).map((g) => ({ label: describeGroup(g), ref: g.primary })),
        members: groups.slice(shown).flatMap(membersOf),
      });
      x += w + 4;
    }

    // The line from the labels to the station (under the lanes, which are drawn after).
    const stationX = input.graphX + colX(data.col, m) - input.graphScrollX;
    const toX = Math.max(input.graphX, stationX);
    if (toX > x) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 2, y);
      ctx.lineTo(toX, y);
      ctx.stroke();
      if (head) head.rail = { from: x - 2, to: toX };
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** Width of the label that folds an opened row. */
const FOLD_W = 22;
const ICON = 12;
const ICON_STEP = 15;
/** Room of the pull request badge at the end of a label. */
const BADGE_W = 16;

interface PillLayout {
  text: string;
  width: number;
  icons: IconName[];
  badge: PrBadge | null;
}

/** What a label shows and how wide it is, with its name shortened to fit `maxWidth`. */
function pillLayout(
  ctx: CanvasRenderingContext2D,
  group: RefGroup,
  maxWidth: number,
  input: DrawInput,
): PillLayout {
  const icons: IconName[] = [];
  if (group.stash) icons.push("archive");
  if (group.tag) icons.push("tag");
  if (group.local) icons.push("laptop");
  const seen = new Set<IconName>();
  for (const { remote } of group.remotes) {
    const icon = input.remoteIcon(remote);
    if (!seen.has(icon)) {
      seen.add(icon);
      icons.push(icon);
    }
  }
  const check = group.isHead ? ICON_STEP : 0;
  const badge = group.tag || group.stash ? null : (input.prBadges?.get(group.name) ?? null);
  const fixed =
    7 + check + (icons.length > 0 ? 4 + icons.length * ICON_STEP : 0) + (badge ? BADGE_W : 0) + 4;
  ctx.font = `${group.isHead ? "700" : "600"} 11px ${FONT}`;
  const text = fitText(ctx, group.name, Math.max(30, maxWidth - fixed));
  return { text, width: fixed + ctx.measureText(text).width, icons, badge };
}

/** Room taken by the dot ahead of the HEAD label. */
const HEAD_DOT_W = 14;

/** The "you are here" dot: a solid core in a soft halo of the same color. */
function drawHeadDot(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string): void {
  const alpha = ctx.globalAlpha;
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha * 0.3;
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  group: RefGroup,
  layout: PillLayout,
  x: number,
  y: number,
  height: number,
  color: string,
  input: DrawInput,
): void {
  const { theme } = input;
  const top = y - height / 2;
  ctx.beginPath();
  ctx.roundRect(x, top, layout.width, height, height / 2);
  let ink: string;
  if (group.local) {
    if (isDarkBackground(theme.background)) {
      // Dark: a plain label in the color of the lane, with night text when it reads.
      ctx.fillStyle = color;
      ctx.fill();
      ink = contrastRatio(color, NIGHT) >= 4.5 ? NIGHT : contrastText(color);
    } else {
      // Light: some lanes carry neither white nor dark text, so a tint with a full outline.
      ctx.fillStyle = theme.background;
      ctx.fill();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = color;
      ctx.stroke();
      ink = theme.foreground;
    }
  } else if (group.tag || group.stash) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = theme.muted;
    ctx.stroke();
    ink = theme.muted;
  } else {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.stroke();
    ink = color;
  }
  let cursor = x + 7;
  if (group.isHead) {
    drawIcon(ctx, "check", cursor + ICON / 2, y, ICON, ink);
    cursor += ICON_STEP;
  }
  ctx.font = `${group.isHead ? "700" : "600"} 11px ${FONT}`;
  ctx.fillStyle = ink;
  ctx.textAlign = "left";
  ctx.fillText(layout.text, cursor, y + 0.5);
  cursor += ctx.measureText(layout.text).width + 4;
  for (const icon of layout.icons) {
    drawIcon(ctx, icon, cursor + ICON / 2, y, ICON, ink);
    cursor += ICON_STEP;
  }
  if (layout.badge) {
    // A round plate keeps the colored icon readable on any label.
    const cx = x + layout.width - 4 - BADGE_W / 2;
    ctx.beginPath();
    ctx.arc(cx, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = theme.background;
    ctx.fill();
    drawIcon(ctx, layout.badge.icon, cx, y, 10, resolveColor(layout.badge.color, theme));
  }
}

/** Shortens `text` with an ellipsis so it fits in `maxWidth` pixels (current font). */
export function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return low === 0 ? "" : `${text.slice(0, low)}…`;
}
