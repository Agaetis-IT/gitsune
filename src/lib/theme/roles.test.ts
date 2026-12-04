import { describe, expect, it } from "vitest";
import { BUILTIN_THEMES, DEFAULT_THEME_ID, GITSUNE_ROLES } from "./builtin";
import { mixColors, rolesOf, withContrast } from "./roles";
import { cloneTheme, contrastRatio, exportTheme, isColor, parseTheme, ROLE_TOKENS } from "./types";

const byId = (id: string) => BUILTIN_THEMES.find((t) => t.id === id)!;

describe("role colors", () => {
  it("are the Gitsune ones for the default theme", () => {
    const gitsune = byId(DEFAULT_THEME_ID);
    expect(rolesOf(gitsune.light, GITSUNE_ROLES.light)).toEqual(GITSUNE_ROLES.light);
    expect(rolesOf(gitsune.dark, GITSUNE_ROLES.dark)).toEqual(GITSUNE_ROLES.dark);
  });

  it("are drawn for every built-in theme, readable on its background and panels", () => {
    for (const theme of BUILTIN_THEMES) {
      for (const mode of ["light", "dark"] as const) {
        const variant = theme[mode];
        const roles = rolesOf(variant, GITSUNE_ROLES[mode]);
        for (const token of ROLE_TOKENS) expect(isColor(roles[token]), token).toBe(true);
        if (variant.roles) continue;
        const grounds = [variant.colors.background, variant.colors.card];
        for (const token of [
          "brand",
          "status-added",
          "status-modified",
          "status-renamed",
        ] as const) {
          for (const ground of grounds) {
            expect(
              contrastRatio(roles[token], ground),
              `${theme.id} ${mode} ${token}`,
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  });

  it("take the lane nearest in hue, and the Gitsune ones when the lanes are gray", () => {
    const variant = cloneTheme(byId("default")).light;
    variant.lanes = variant.lanes.map(() => "#808080");
    variant.lanes[0] = "#0b7a3e"; // green, dark enough on white
    expect(rolesOf(variant, GITSUNE_ROLES.light)["status-added"]).toBe("#0b7a3e");
    variant.lanes[0] = "#808080";
    expect(rolesOf(variant, GITSUNE_ROLES.light)["status-renamed"]).toBe(
      withContrast(GITSUNE_ROLES.light["status-renamed"], ["#ffffff"], 4.5, "#0a0a0a"),
    );
  });

  it("keep the ones a theme sets, through export and import", () => {
    const theme = cloneTheme(byId("nord"));
    theme.dark.roles = { brand: "#123456", "status-added": "not a color" };
    const parsed = parseTheme(JSON.parse(exportTheme(theme)));
    expect(parsed?.dark.roles).toEqual({ brand: "#123456" });
    expect(rolesOf(parsed!.dark, GITSUNE_ROLES.dark).brand).toBe("#123456");
    expect(parsed?.light.roles).toBeUndefined();
  });

  it("mix two colors", () => {
    expect(mixColors("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mixColors("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mixColors("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});
