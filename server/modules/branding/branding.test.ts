import { describe, expect, it } from "vitest";
import {
  BRAND_V2_COLORS,
  DEFAULT_BRAND_EXTENDED,
  DEFAULT_BRAND_IDENTITY,
  buildBrandCssTokens,
  generateShadeRamp,
  hexToCmyk,
  hexToRgb,
  sanitizeBrandIdentity,
} from "../../../shared/brandIdentity";
import {
  buildBrandPatternDataUrl,
  buildOrnamentalBorderSvg,
  buildStandaloneLatticeSvg,
  buildStandaloneStarSvg,
  validateLogoFile,
} from "../../../client/src/features/branding/utils/brandTheme";
import { brandingThemeUpdateInputSchema } from "./branding.validation";
import { evaluateBrandContrast } from "./branding.service";

describe("branding.validation", () => {
  it("accepts the official Manarah v2 brand identity payload", () => {
    const parsed = brandingThemeUpdateInputSchema.safeParse({
      colors: BRAND_V2_COLORS,
      extended: DEFAULT_BRAND_EXTENDED,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.colors.colorPrimary1).toBe("#078091");
      expect(parsed.data.colors.colorPrimary2).toBe("#BBAB78");
    }
  });

  it("rejects CSS injection attempts in color fields", () => {
    const parsed = brandingThemeUpdateInputSchema.safeParse({
      colors: {
        ...BRAND_V2_COLORS,
        colorPrimary1: "#078091; background: url(javascript:alert(1))",
      },
      extended: DEFAULT_BRAND_EXTENDED,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects invalid font names outside allowlist", () => {
    const parsed = brandingThemeUpdateInputSchema.safeParse({
      colors: BRAND_V2_COLORS,
      extended: {
        ...DEFAULT_BRAND_EXTENDED,
        primaryFont: "EvilFont'; } body { display: none; } /*",
      },
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects out-of-range border radius and pattern opacity", () => {
    const parsed = brandingThemeUpdateInputSchema.safeParse({
      colors: BRAND_V2_COLORS,
      extended: {
        ...DEFAULT_BRAND_EXTENDED,
        patternOpacity: 0.95,
        borderRadiusRem: 5,
      },
    });
    expect(parsed.success).toBe(false);
  });

  it("sanitizes untrusted JSON safely with v2 defaults", () => {
    const clean = sanitizeBrandIdentity({
      colors: { colorPrimary1: "not-a-color", colorPrimary2: "#bbab78" },
      extended: { patternStyle: "invalid", borderRadiusRem: 99, metaTitle: "  منارة  " },
    });
    expect(clean.colors.colorPrimary1).toBe("#078091");
    expect(clean.colors.colorPrimary2).toBe("#BBAB78");
    expect(clean.extended.patternStyle).toBe("lattice");
    expect(clean.extended.borderRadiusRem).toBe(0.625);
  });
});

describe("branding.service & brandTheme utilities", () => {
  it("reports accessible contrast for official v2 primary colors", () => {
    const result = evaluateBrandContrast(BRAND_V2_COLORS);
    expect(result.primary1OnWhite.ratio).toBeGreaterThanOrEqual(4.5);
    expect(result.primary2OnDark.ratio).toBeGreaterThanOrEqual(7);
  });

  it("converts official v2 primary colors accurately to RGB and CMYK", () => {
    expect(hexToRgb(BRAND_V2_COLORS.colorPrimary2)).toEqual({ r: 187, g: 171, b: 120 });
    expect(hexToCmyk(BRAND_V2_COLORS.colorPrimary1).c).toBeGreaterThan(80);
  });

  it("generates 5-step shade ramp matching brand guide structure", () => {
    const ramp = generateShadeRamp(BRAND_V2_COLORS.colorPrimary1);
    expect(ramp).toHaveLength(5);
    expect(ramp[1]).toBe("#078091");
  });

  it("builds valid CSS custom property tokens", () => {
    const css = buildBrandCssTokens(DEFAULT_BRAND_IDENTITY);
    expect(css).toContain("--brand-primary-1: #078091;");
    expect(css).toContain("--brand-primary-2: #BBAB78;");
    expect(css).toContain("--brand-secondary-3: #14406D;");
  });

  it("returns data URLs for patterns and safe SVG markup", () => {
    expect(buildBrandPatternDataUrl("lattice", "#FFFFFF", 0.08)).toContain("data:image/svg+xml");
    expect(buildBrandPatternDataUrl("star-grid", "#BBAB78", 0.12)).toContain("data:image/svg+xml");
    expect(buildBrandPatternDataUrl("none", "#FFFFFF", 0.08)).toBe("none");
    expect(buildStandaloneStarSvg("javascript:alert(1)", "filled")).toContain("#078091");
    expect(buildStandaloneLatticeSvg("#BBAB78")).toContain("#BBAB78");
    expect(buildOrnamentalBorderSvg("#BBAB78", "filled")).toContain("borderRibbon");
  });

  it("validates logo file type and size limits", () => {
    const badFile = new File(["hello"], "evil.svg", { type: "image/svg+xml" });
    expect(validateLogoFile(badFile).valid).toBe(false);

    const okFile = new File([new Uint8Array(100)], "logo.png", { type: "image/png" });
    expect(validateLogoFile(okFile).valid).toBe(true);
  });
});
