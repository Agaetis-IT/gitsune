/**
 * The role colors of a theme (brand, file states, refs): the ones it sets, and for the others
 * colors drawn from the rest of the theme, so that a theme made before they existed still gets
 * readable ones. The rules are those of the design system's "Themes" section.
 */
import { contrastText } from "@/lib/metro/palette";
import { contrastRatio, hueOf, type RoleColors, type RoleToken, type ThemeVariant } from "./types";

/** Minimum contrast of each role on `background` and `card`. */
const MIN_CONTRAST: Record<RoleToken, number> = {
  brand: 4.5,
  "brand-foreground": 0,
  "brand-subtle": 0,
  "status-added": 4.5,
  "status-modified": 4.5,
  "status-deleted": 4.5,
  "status-renamed": 4.5,
  "ref-local": 3,
  "ref-remote": 3,
};

/** The hue each role drawn from the lanes is taken near. */
const ROLE_HUES = {
  "status-added": 150,
  "status-modified": 45,
  "status-renamed": 200,
  "ref-local": 30,
  "ref-remote": 155,
} as const;

type LaneRole = keyof typeof ROLE_HUES;

const toRgb = (hex: string): [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/** `a` moved toward `b` by `amount` (0 gives `a`, 1 gives `b`), as `#rrggbb`. */
export function mixColors(a: string, b: string, amount: number): string {
  const [ra, ga, ba] = toRgb(a);
  const [rb, gb, bb] = toRgb(b);
  const channel = (x: number, y: number) =>
    Math.round(x + (y - x) * amount)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(ra, rb)}${channel(ga, gb)}${channel(ba, bb)}`;
}

/**
 * `color`, or the closest mix of it with `toward` that reaches `min` on every ground. `toward`
 * is the text color of the theme, so the mix gets darker on a light theme and lighter on a dark
 * one.
 */
export function withContrast(
  color: string,
  grounds: string[],
  min: number,
  toward: string,
): string {
  for (let step = 0; step <= 20; step++) {
    const candidate = mixColors(color, toward, step / 20);
    if (grounds.every((ground) => contrastRatio(candidate, ground) >= min)) return candidate;
  }
  return toward.slice(0, 7);
}

const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** The lane whose hue is the closest to `hue`, among the colorful ones; `null` if none is. */
function nearestLane(variant: ThemeVariant, hue: number): string | null {
  const best = variant.lanes
    .map((color) => ({ color: color.slice(0, 7), ...hueOf(color) }))
    .filter((c) => c.chroma > 0.15)
    .map((c) => ({ color: c.color, d: hueDistance(c.hue, hue) }))
    .sort((a, b) => a.d - b.d)[0];
  return best ? best.color : null;
}

/**
 * Every role color of a variant. `fallback` gives the roles of the reference theme for the same
 * mode: they are used when the variant has no colorful lane to draw them from.
 */
export function rolesOf(variant: ThemeVariant, fallback: RoleColors): RoleColors {
  const own = variant.roles ?? {};
  const { background, card, foreground, ring, destructive } = variant.colors;
  const grounds = [background.slice(0, 7), card.slice(0, 7)];
  const readable = (token: RoleToken, color: string) =>
    withContrast(color, grounds, MIN_CONTRAST[token], foreground.slice(0, 7));
  const fromLane = (token: LaneRole) =>
    own[token] ?? readable(token, nearestLane(variant, ROLE_HUES[token]) ?? fallback[token]);

  const brand = own.brand ?? readable("brand", ring.slice(0, 7));
  return {
    brand,
    "brand-foreground": own["brand-foreground"] ?? contrastText(brand.slice(0, 7)),
    "brand-subtle": own["brand-subtle"] ?? mixColors(background.slice(0, 7), brand, 0.15),
    "status-added": fromLane("status-added"),
    "status-modified": fromLane("status-modified"),
    "status-deleted": own["status-deleted"] ?? readable("status-deleted", destructive.slice(0, 7)),
    "status-renamed": fromLane("status-renamed"),
    "ref-local": fromLane("ref-local"),
    "ref-remote": fromLane("ref-remote"),
  };
}
