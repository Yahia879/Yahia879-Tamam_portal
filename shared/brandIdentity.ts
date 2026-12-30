import { z } from "zod";

export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export const hexColorSchema = z
  .string()
  .trim()
  .regex(HEX_COLOR_REGEX, "قيمة اللون يجب أن تكون بصيغة HEX صالحة مثل #078091")
  .transform((val) => val.toUpperCase());

export const BRAND_V2_COLORS = {
  // الألوان الأساسية (60%)
  colorPrimary1: "#078091", // التركواز الرسمي
  colorPrimary2: "#BBAB78", // الذهبي الرملي الرسمي
  // الألوان الثانوية (40%)
  colorSecondary1: "#7B4D35", // البني الدافئ
  colorSecondary2: "#2C558D", // الأزرق الملكي
  colorSecondary3: "#14406D", // الكحلي الداكن
  colorSecondary4: "#D3841C", // العنبري الذهبي
  colorSecondary5: "#A53831", // الأحمر القرميدي
} as const;

export const BRAND_V2_COLOR_META = [
  {
    key: "colorPrimary1",
    label: "اللون الرئيسي الأول (التركواز)",
    shortLabel: "رئيسي 1",
    role: "primary",
    ratio: 30,
    pdfCmyk: "86 / 35 / 37 / 5",
    pdfRgb: "7 / 128 / 145",
    description: "يُستخدم في القائمة الجانبية، الأزرار الرئيسية، والعناصر القيادية (30% من المساحة البصرية)",
  },
  {
    key: "colorPrimary2",
    label: "اللون الرئيسي الثاني (الذهبي الرملي)",
    shortLabel: "رئيسي 2",
    role: "primary",
    ratio: 30,
    pdfCmyk: "28 / 28 / 61 / 0",
    pdfRgb: "187 / 171 / 120",
    description: "يُستخدم في التمييز، العناصر النشطة، والتدرجات التكميلية (30% من المساحة البصرية)",
  },
  {
    key: "colorSecondary1",
    label: "ثانوي 1 (البني الدافئ)",
    shortLabel: "ثانوي 1",
    role: "secondary",
    ratio: 8,
    description: "لون داعم للرسوم البيانية والتصنيفات المعمارية",
  },
  {
    key: "colorSecondary2",
    label: "ثانوي 2 (الأزرق الملكي)",
    shortLabel: "ثانوي 2",
    role: "secondary",
    ratio: 8,
    description: "لون داعم للمؤشرات والبطاقات المعلوماتية",
  },
  {
    key: "colorSecondary3",
    label: "ثانوي 3 (الكحلي الداكن)",
    shortLabel: "ثانوي 3",
    role: "secondary",
    ratio: 8,
    description: "لون داعم لعمق التدرجات والعناوين والتقارير الرسمية",
  },
  {
    key: "colorSecondary4",
    label: "ثانوي 4 (العنبري الذهبي)",
    shortLabel: "ثانوي 4",
    role: "secondary",
    ratio: 8,
    description: "لون داعم للتنبيهات وحالات المتابعة والرسوم البيانية",
  },
  {
    key: "colorSecondary5",
    label: "ثانوي 5 (الأحمر القرميدي)",
    shortLabel: "ثانوي 5",
    role: "secondary",
    ratio: 8,
    description: "لون داعم للتنبيهات المهمة والتباين البصري في المخططات",
  },
] as const;

export const BRAND_FONT_OPTIONS = [
  {
    id: "cairo",
    label: "Cairo",
    stack: "'Cairo', 'SF Saladin', 'GE SS', system-ui, sans-serif",
    note: "خط ويب سريع ومقروء ومناسب للواجهات والتقارير",
  },
  {
    id: "sf-saladin",
    label: "SF Saladin",
    stack: "'SF Saladin', 'Cairo', system-ui, sans-serif",
    note: "الخط الرئيسي للهوية (يتحول تلقائياً لـ Cairo إن لم يكن مثبتاً على الجهاز)",
  },
  {
    id: "ge-ss",
    label: "GE SS",
    stack: "'GE SS Two', 'GE SS', 'Tajawal', 'Cairo', system-ui, sans-serif",
    note: "الخط الثانوي للهوية (يتحول تلقائياً لـ Tajawal وCairo إن لم يكن مثبتاً)",
  },
  {
    id: "tajawal",
    label: "Tajawal",
    stack: "'Tajawal', 'Cairo', system-ui, sans-serif",
    note: "خط عربي عصري وخفيف للعناوين والمحتوى",
  },
  {
    id: "ibm-plex-sans-arabic",
    label: "IBM Plex Sans Arabic",
    stack: "'IBM Plex Sans Arabic', 'Cairo', system-ui, sans-serif",
    note: "خط مؤسسي ممتاز للوحات البيانات والأرقام",
  },
] as const;

export const BRAND_ENGLISH_FONT_OPTIONS = [
  {
    id: "source-code-pro",
    label: "Source Code Pro",
    stack: "'Source Code Pro', 'Source Code Variable', ui-monospace, monospace",
    note: "خط إنجليزي وأرقام تقنية واضح ومطابق لهوية المنصة",
  },
  {
    id: "cairo",
    label: "Cairo / System Mono",
    stack: "'Cairo', ui-monospace, SFMono-Regular, Menlo, monospace",
    note: "موحّد مع الخط العربي",
  },
] as const;

export const BRAND_PATTERN_OPTIONS = [
  {
    id: "lattice",
    label: "شبكة النجمة الثمانية",
    description: "نمط هندسي متداخل من النجوم الثمانية والأشكال المعينية",
  },
  {
    id: "star-grid",
    label: "شبكة النجوم المتصلة",
    description: "تكرار هندسي متصل للنجوم الثمانية بأسلوب معماري إسلامي",
  },
  {
    id: "stars",
    label: "نجوم ثمانية خفيفة",
    description: "عناصر نجمة ثمانية منفصلة ومتكررة بهدوء",
  },
  {
    id: "subtle",
    label: "زخرفة ناعمة",
    description: "نمط هندسي بسيط وهادئ للخلفيات والبطاقات",
  },
  {
    id: "none",
    label: "بدون زخرفة",
    description: "خلفيات نظيفة تماماً دون نمط هندسي",
  },
] as const;

export const BRAND_PATTERN_COLORS = [
  { id: "white", label: "أبيض" },
  { id: "gold", label: "ذهبي رملي" },
  { id: "primary", label: "تركواز" },
] as const;

export const BRAND_GRADIENT_STYLES = [
  { id: "official", label: "تدرج الهوية الرسمي (تركواز ← كحلي)" },
  { id: "gold-accent", label: "تدرج دافئ (تركواز ← ذهبي رملي)" },
  { id: "solid", label: "لون مسطّح رسمي (بدون تدرج)" },
] as const;

export const BRAND_SIDEBAR_MODES = [
  { id: "primary", label: "لون الهوية الرئيسي (تركواز)" },
  { id: "navy", label: "الكحلي المؤسسي (#14406D)" },
  { id: "charcoal", label: "داكن محايد" },
] as const;

export const brandColorsSchema = z.object({
  colorPrimary1: hexColorSchema,
  colorPrimary2: hexColorSchema,
  colorSecondary1: hexColorSchema,
  colorSecondary2: hexColorSchema,
  colorSecondary3: hexColorSchema,
  colorSecondary4: hexColorSchema,
  colorSecondary5: hexColorSchema,
});

export const brandFontIdSchema = z.enum([
  "cairo",
  "sf-saladin",
  "ge-ss",
  "tajawal",
  "ibm-plex-sans-arabic",
]);

export const brandEnglishFontIdSchema = z.enum(["source-code-pro", "cairo"]);

export const brandPatternIdSchema = z.enum(["lattice", "star-grid", "stars", "subtle", "none"]);

export const brandPatternColorSchema = z.enum(["white", "gold", "primary"]);

export const brandGradientStyleSchema = z.enum(["official", "gold-accent", "solid"]);

export const brandSidebarModeSchema = z.enum(["primary", "navy", "charcoal"]);

export const brandExtendedConfigSchema = z.object({
  primaryFont: brandFontIdSchema.default("cairo"),
  englishFont: brandEnglishFontIdSchema.default("source-code-pro"),
  patternStyle: brandPatternIdSchema.default("lattice"),
  patternColor: brandPatternColorSchema.default("white"),
  patternOpacity: z.number().min(0).max(0.25).default(0.08),
  gradientStyle: brandGradientStyleSchema.default("official"),
  sidebarMode: brandSidebarModeSchema.default("primary"),
  borderRadiusRem: z.number().min(0.25).max(1.25).default(0.625),
  metaTitle: z.string().trim().max(120).default(""),
});

export const brandThemeUpdateSchema = z.object({
  colors: brandColorsSchema,
  extended: brandExtendedConfigSchema,
});

export type BrandColors = z.infer<typeof brandColorsSchema>;
export type BrandFontId = z.infer<typeof brandFontIdSchema>;
export type BrandEnglishFontId = z.infer<typeof brandEnglishFontIdSchema>;
export type BrandPatternId = z.infer<typeof brandPatternIdSchema>;
export type BrandPatternColorId = z.infer<typeof brandPatternColorSchema>;
export type BrandGradientStyle = z.infer<typeof brandGradientStyleSchema>;
export type BrandSidebarMode = z.infer<typeof brandSidebarModeSchema>;
export type BrandExtendedConfig = z.infer<typeof brandExtendedConfigSchema>;

export interface BrandIdentityConfig {
  colors: BrandColors;
  extended: BrandExtendedConfig;
  updatedAt?: string;
}

export const DEFAULT_BRAND_EXTENDED: BrandExtendedConfig = {
  primaryFont: "cairo",
  englishFont: "source-code-pro",
  patternStyle: "lattice",
  patternColor: "white",
  patternOpacity: 0.08,
  gradientStyle: "official",
  sidebarMode: "primary",
  borderRadiusRem: 0.625,
  metaTitle: "",
};

export const DEFAULT_BRAND_IDENTITY: BrandIdentityConfig = {
  colors: { ...BRAND_V2_COLORS },
  extended: { ...DEFAULT_BRAND_EXTENDED },
};

export interface BrandPreset {
  id: string;
  name: string;
  description: string;
  isOfficial?: boolean;
  colors: BrandColors;
  extended: Partial<BrandExtendedConfig>;
}

export const BRAND_PRESETS: BrandPreset[] = [
  {
    id: "manarah-official",
    name: "الهوية الرسمية (منارة)",
    description: "الألوان الأساسية والثانوية والأنماط المعتمدة لجمعية عمارة المساجد",
    isOfficial: true,
    colors: { ...BRAND_V2_COLORS },
    extended: {
      patternStyle: "lattice",
      patternColor: "white",
      gradientStyle: "official",
      sidebarMode: "primary",
      englishFont: "source-code-pro",
    },
  },
  {
    id: "manarah-navy",
    name: "منارة — طابع تنفيذي كحلي",
    description: "نسخة رسمية تستخدم الكحلي الداكن للقائمة الجانبية مع التركواز والذهبي الرملي",
    colors: {
      ...BRAND_V2_COLORS,
    },
    extended: {
      patternStyle: "star-grid",
      patternColor: "gold",
      gradientStyle: "official",
      sidebarMode: "navy",
    },
  },
  {
    id: "legacy-tamam",
    name: "الألوان السابقة (تمام)",
    description: "لوحة الألوان القديمة للنظام للرجوع إليها عند الحاجة",
    colors: {
      colorPrimary1: "#09707E",
      colorPrimary2: "#0891B2",
      colorSecondary1: "#6366F1",
      colorSecondary2: "#F59E0B",
      colorSecondary3: "#EF4444",
      colorSecondary4: "#8B5CF6",
      colorSecondary5: "#10B981",
    },
    extended: {
      patternStyle: "subtle",
      patternColor: "white",
      gradientStyle: "official",
      sidebarMode: "primary",
    },
  },
];

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_REGEX.test(value.trim());
}

export function normalizeHex(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback.toUpperCase();
  const trimmed = value.trim();
  return HEX_COLOR_REGEX.test(trimmed) ? trimmed.toUpperCase() : fallback.toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const safe = normalizeHex(hex, BRAND_V2_COLORS.colorPrimary1).slice(1);
  return {
    r: parseInt(safe.slice(0, 2), 16),
    g: parseInt(safe.slice(2, 4), 16),
    b: parseInt(safe.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

export function hexToCmyk(hex: string): { c: number; m: number; y: number; k: number } {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const k = 1 - Math.max(rn, gn, bn);
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
  const c = (1 - rn - k) / (1 - k);
  const m = (1 - gn - k) / (1 - k);
  const y = (1 - bn - k) / (1 - k);
  return {
    c: Math.round(c * 100),
    m: Math.round(m * 100),
    y: Math.round(y * 100),
    k: Math.round(k * 100),
  };
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const w = Math.max(0, Math.min(1, weightB));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(
    a.r * (1 - w) + b.r * w,
    a.g * (1 - w) + b.g * w,
    a.b * (1 - w) + b.b * w
  );
}

/**
 * توليد تدرج لوني من 5 درجات متناغمة من اللون الأساسي
 */
export function generateShadeRamp(hex: string): string[] {
  const base = normalizeHex(hex, BRAND_V2_COLORS.colorPrimary1);
  return [
    mixHex(base, "#000000", 0.25),
    base,
    mixHex(base, "#FFFFFF", 0.25),
    mixHex(base, "#FFFFFF", 0.48),
    mixHex(base, "#FFFFFF", 0.7),
  ];
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function getContrastLevel(ratio: number): "AAA" | "AA" | "AA Large" | "Fail" {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "AA Large";
  return "Fail";
}

export function getReadableTextColor(backgroundHex: string): "#FFFFFF" | "#111827" {
  const whiteRatio = getContrastRatio(backgroundHex, "#FFFFFF");
  const darkRatio = getContrastRatio(backgroundHex, "#111827");
  return whiteRatio >= darkRatio ? "#FFFFFF" : "#111827";
}

export function getFontStack(fontId: BrandFontId): string {
  return BRAND_FONT_OPTIONS.find((f) => f.id === fontId)?.stack ?? BRAND_FONT_OPTIONS[0].stack;
}

export function getEnglishFontStack(fontId: BrandEnglishFontId): string {
  return (
    BRAND_ENGLISH_FONT_OPTIONS.find((f) => f.id === fontId)?.stack ??
    BRAND_ENGLISH_FONT_OPTIONS[0].stack
  );
}

export function resolvePatternColorHex(
  patternColor: BrandPatternColorId,
  colors: BrandColors
): string {
  if (patternColor === "gold") return colors.colorPrimary2;
  if (patternColor === "primary") return colors.colorPrimary1;
  return "#FFFFFF";
}

/**
 * تحليل آمن لبيانات الهوية البصرية القادمة من JSON خارجي أو التخزين المحلي
 */
export function sanitizeBrandIdentity(input: unknown): BrandIdentityConfig {
  const fallback: BrandIdentityConfig = {
    colors: { ...BRAND_V2_COLORS },
    extended: { ...DEFAULT_BRAND_EXTENDED },
  };
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return fallback;
  }

  const record = input as Record<string, unknown>;
  const rawColors =
    record.colors && typeof record.colors === "object" && !Array.isArray(record.colors)
      ? (record.colors as Record<string, unknown>)
      : record;
  const rawExtended =
    record.extended && typeof record.extended === "object" && !Array.isArray(record.extended)
      ? (record.extended as Record<string, unknown>)
      : {};

  const parsedColors: BrandColors = {
    colorPrimary1: normalizeHex(rawColors.colorPrimary1, BRAND_V2_COLORS.colorPrimary1),
    colorPrimary2: normalizeHex(rawColors.colorPrimary2, BRAND_V2_COLORS.colorPrimary2),
    colorSecondary1: normalizeHex(rawColors.colorSecondary1, BRAND_V2_COLORS.colorSecondary1),
    colorSecondary2: normalizeHex(rawColors.colorSecondary2, BRAND_V2_COLORS.colorSecondary2),
    colorSecondary3: normalizeHex(rawColors.colorSecondary3, BRAND_V2_COLORS.colorSecondary3),
    colorSecondary4: normalizeHex(rawColors.colorSecondary4, BRAND_V2_COLORS.colorSecondary4),
    colorSecondary5: normalizeHex(rawColors.colorSecondary5, BRAND_V2_COLORS.colorSecondary5),
  };

  const extendedResult = brandExtendedConfigSchema.safeParse({
    primaryFont: rawExtended.primaryFont,
    englishFont: rawExtended.englishFont,
    patternStyle: rawExtended.patternStyle,
    patternColor: rawExtended.patternColor,
    patternOpacity:
      typeof rawExtended.patternOpacity === "number" ? rawExtended.patternOpacity : undefined,
    gradientStyle: rawExtended.gradientStyle,
    sidebarMode: rawExtended.sidebarMode,
    borderRadiusRem:
      typeof rawExtended.borderRadiusRem === "number" ? rawExtended.borderRadiusRem : undefined,
    metaTitle: typeof rawExtended.metaTitle === "string" ? rawExtended.metaTitle : undefined,
  });

  return {
    colors: parsedColors,
    extended: extendedResult.success ? extendedResult.data : { ...DEFAULT_BRAND_EXTENDED },
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : undefined,
  };
}

/**
 * توليد CSS Variables كاملة جاهزة للتصدير والاستخدام الخارجي
 */
export function buildBrandCssTokens(config: BrandIdentityConfig): string {
  const { colors, extended } = config;
  const primaryFg = getReadableTextColor(colors.colorPrimary1);
  const goldFg = getReadableTextColor(colors.colorPrimary2);
  const primaryFontStack = getFontStack(extended.primaryFont);
  const englishFontStack = getEnglishFontStack(extended.englishFont);
  const sidebarBg =
    extended.sidebarMode === "navy"
      ? colors.colorSecondary3
      : extended.sidebarMode === "charcoal"
        ? "#1C2430"
        : mixHex(colors.colorPrimary1, "#000000", 0.16);

  return `:root {
  /* جمعية عمارة المساجد (منارة) - متغيرات الهوية البصرية */
  --brand-primary-1: ${colors.colorPrimary1};
  --brand-primary-2: ${colors.colorPrimary2};
  --brand-secondary-1: ${colors.colorSecondary1};
  --brand-secondary-2: ${colors.colorSecondary2};
  --brand-secondary-3: ${colors.colorSecondary3};
  --brand-secondary-4: ${colors.colorSecondary4};
  --brand-secondary-5: ${colors.colorSecondary5};

  /* متغيرات النظام الدلالية */
  --primary: ${colors.colorPrimary1};
  --primary-foreground: ${primaryFg};
  --gold: ${colors.colorPrimary2};
  --gold-foreground: ${goldFg};
  --sidebar: ${sidebarBg};
  --sidebar-primary: ${colors.colorPrimary2};
  --sidebar-primary-foreground: ${goldFg};
  --radius: ${extended.borderRadiusRem}rem;
  --font-brand-sans: ${primaryFontStack};
  --font-brand-mono: ${englishFontStack};
  --font-sans: ${primaryFontStack};
  --font-mono: ${englishFontStack};
}
`;
}
