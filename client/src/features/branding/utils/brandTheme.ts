import {
  DEFAULT_BRAND_IDENTITY,
  buildBrandCssTokens,
  getEnglishFontStack,
  getFontStack,
  getReadableTextColor,
  mixHex,
  resolvePatternColorHex,
  sanitizeBrandIdentity,
  type BrandColors,
  type BrandExtendedConfig,
  type BrandIdentityConfig,
  type BrandPatternId,
} from "@shared/brandIdentity";

const STORAGE_KEY = "tamam_brand_identity";
const ALLOWED_IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/jpg"]);
export const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024;

/**
 * أنماط SVG الهندسية الإسلامية للهوية البصرية
 */
export function buildBrandPatternDataUrl(
  pattern: BrandPatternId,
  colorHex = "#FFFFFF",
  opacity = 0.08
): string {
  if (pattern === "none" || opacity <= 0) return "none";
  const encodedColor = encodeURIComponent(colorHex);
  const alpha = Math.max(0, Math.min(0.45, opacity)).toFixed(3);

  if (pattern === "lattice") {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 64 64'>
      <g fill='none' stroke='${encodedColor}' stroke-opacity='${alpha}' stroke-width='1.5'>
        <polygon points='32,8 38.6,18.2 50.6,14.6 47,26.6 56,32 47,37.4 50.6,49.4 38.6,45.8 32,56 25.4,45.8 13.4,49.4 17,37.4 8,32 17,26.6 13.4,14.6 25.4,18.2'/>
        <rect x='23' y='23' width='18' height='18' transform='rotate(45 32 32)'/>
        <path d='M0 0L14 14M64 0L50 14M0 64L14 50M64 64L50 50'/>
        <circle cx='32' cy='32' r='4.5'/>
      </g>
    </svg>`;
    return `url("data:image/svg+xml,${svg.replace(/\s+/g, " ").trim()}")`;
  }

  if (pattern === "star-grid") {
    // شبكة النجوم الثمانية المتصلة
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='56' height='56' viewBox='0 0 56 56'>
      <g fill='${encodedColor}' fill-opacity='${alpha}' fill-rule='evenodd'>
        <path d='M28 4l6.5 9.5L46 11l-2.5 11.5L53 28l-9.5 5.5L46 45l-11.5-2.5L28 52l-6.5-9.5L10 45l2.5-11.5L3 28l9.5-5.5L10 11l11.5 2.5L28 4zm0 11a13 13 0 100 26 13 13 0 000-26z'/>
      </g>
      <g fill='none' stroke='${encodedColor}' stroke-opacity='${alpha}' stroke-width='1.5'>
        <path d='M0 0h10M46 0h10M0 56h10M46 56h10M0 0v10M56 0v10M0 46v10M56 46v10'/>
      </g>
    </svg>`;
    return `url("data:image/svg+xml,${svg.replace(/\s+/g, " ").trim()}")`;
  }

  if (pattern === "stars") {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='72' height='72' viewBox='0 0 72 72'>
      <g fill='none' stroke='${encodedColor}' stroke-opacity='${alpha}' stroke-width='1.6'>
        <rect x='22' y='22' width='28' height='28'/>
        <rect x='22' y='22' width='28' height='28' transform='rotate(45 36 36)'/>
      </g>
    </svg>`;
    return `url("data:image/svg+xml,${svg.replace(/\s+/g, " ").trim()}")`;
  }

  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='60' height='60' viewBox='0 0 60 60'>
    <g fill='${encodedColor}' fill-opacity='${alpha}' fill-rule='evenodd'>
      <path d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/>
    </g>
  </svg>`;
  return `url("data:image/svg+xml,${svg.replace(/\s+/g, " ").trim()}")`;
}

export function buildStandaloneStarSvg(colorHex: string, variant: "filled" | "outline"): string {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(colorHex) ? colorHex : "#078091";
  if (variant === "filled") {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <g fill="${safeHex}">
    <rect x="34" y="34" width="60" height="60"/>
    <rect x="34" y="34" width="60" height="60" transform="rotate(45 64 64)"/>
  </g>
  <circle cx="64" cy="64" r="16" fill="#FFFFFF"/>
</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <g fill="none" stroke="${safeHex}" stroke-width="5">
    <rect x="34" y="34" width="60" height="60"/>
    <rect x="34" y="34" width="60" height="60" transform="rotate(45 64 64)"/>
  </g>
  <rect x="46" y="46" width="36" height="36" fill="none" stroke="${safeHex}" stroke-width="3" transform="rotate(22.5 64 64)"/>
</svg>`;
}

export function buildStandaloneLatticeSvg(colorHex: string): string {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(colorHex) ? colorHex : "#078091";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <pattern id="manarahLattice" width="64" height="64" patternUnits="userSpaceOnUse">
      <g fill="none" stroke="${safeHex}" stroke-width="2">
        <polygon points="32,6 39,17 52,13 48,26 58,32 48,38 52,51 39,47 32,58 25,47 12,51 16,38 6,32 16,26 12,13 25,17"/>
        <rect x="22" y="22" width="20" height="20" transform="rotate(45 32 32)"/>
        <path d="M0 0L14 14M64 0L50 14M0 64L14 50M64 64L50 50"/>
        <circle cx="32" cy="32" r="5"/>
      </g>
    </pattern>
  </defs>
  <rect width="256" height="256" fill="url(#manarahLattice)"/>
</svg>`;
}

export function buildOrnamentalBorderSvg(colorHex: string, variant: "filled" | "outline" = "filled"): string {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(colorHex) ? colorHex : "#078091";
  const drawAttr =
    variant === "filled"
      ? `fill="${safeHex}" stroke="${safeHex}" stroke-width="1"`
      : `fill="none" stroke="${safeHex}" stroke-width="2.2"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="84" height="256" viewBox="0 0 84 256">
  <defs>
    <pattern id="borderRibbon" width="84" height="64" patternUnits="userSpaceOnUse">
      <g ${drawAttr}>
        <polygon points="42,6 48,16 59,13 56,24 66,32 56,40 59,51 48,48 42,58 36,48 25,51 28,40 18,32 28,24 25,13 36,16"/>
        <path d="M8 0L22 14M76 0L62 14M8 64L22 50M76 64L62 50" fill="none" stroke="${safeHex}" stroke-width="3"/>
      </g>
      <circle cx="42" cy="32" r="8" fill="#FFFFFF" stroke="${safeHex}" stroke-width="2"/>
    </pattern>
  </defs>
  <rect width="84" height="256" fill="url(#borderRibbon)"/>
  <line x1="6" y1="0" x2="6" y2="256" stroke="${safeHex}" stroke-width="4"/>
  <line x1="78" y1="0" x2="78" y2="256" stroke="${safeHex}" stroke-width="4"/>
</svg>`;
}

/**
 * تطبيق متغيرات الهوية البصرية الكاملة على DOM بشكل فوري وآمن
 */
export function applyBrandIdentityToDOM(
  colors: BrandColors,
  extended?: Partial<BrandExtendedConfig>
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const safe = sanitizeBrandIdentity({ colors, extended });
  const c = safe.colors;
  const ext = safe.extended;

  // متغيرات الهوية
  root.style.setProperty("--brand-primary-1", c.colorPrimary1);
  root.style.setProperty("--brand-primary-2", c.colorPrimary2);
  root.style.setProperty("--brand-secondary-1", c.colorSecondary1);
  root.style.setProperty("--brand-secondary-2", c.colorSecondary2);
  root.style.setProperty("--brand-secondary-3", c.colorSecondary3);
  root.style.setProperty("--brand-secondary-4", c.colorSecondary4);
  root.style.setProperty("--brand-secondary-5", c.colorSecondary5);

  // ربط الألوان بالمتغيرات الدلالية الفعلية لـ Tailwind v4
  root.style.setProperty("--primary", c.colorPrimary1);
  root.style.setProperty("--primary-foreground", getReadableTextColor(c.colorPrimary1));
  root.style.setProperty("--teal", c.colorPrimary1);
  root.style.setProperty("--teal-foreground", getReadableTextColor(c.colorPrimary1));
  root.style.setProperty("--gold", c.colorPrimary2);
  root.style.setProperty("--gold-foreground", getReadableTextColor(c.colorPrimary2));
  root.style.setProperty("--ring", c.colorPrimary1);

  // ألوان المخططات الرسومية
  root.style.setProperty("--chart-1", c.colorPrimary1);
  root.style.setProperty("--chart-2", c.colorPrimary2);
  root.style.setProperty("--chart-3", c.colorSecondary2);
  root.style.setProperty("--chart-4", c.colorSecondary4);
  root.style.setProperty("--chart-5", c.colorSecondary5);

  // القائمة الجانبية
  let sidebarBg = mixHex(c.colorPrimary1, "#000000", 0.16);
  if (ext.sidebarMode === "navy") {
    sidebarBg = c.colorSecondary3;
  } else if (ext.sidebarMode === "charcoal") {
    sidebarBg = "#1C2430";
  }
  const sidebarAccent = mixHex(sidebarBg, "#FFFFFF", 0.14);
  root.style.setProperty("--sidebar", sidebarBg);
  root.style.setProperty("--sidebar-background", sidebarBg);
  root.style.setProperty("--sidebar-foreground", getReadableTextColor(sidebarBg));
  root.style.setProperty("--sidebar-accent", sidebarAccent);
  root.style.setProperty("--sidebar-accent-foreground", "#FFFFFF");
  root.style.setProperty("--sidebar-primary", c.colorPrimary2);
  root.style.setProperty("--sidebar-primary-foreground", getReadableTextColor(c.colorPrimary2));
  root.style.setProperty("--sidebar-ring", c.colorPrimary2);

  // التدرجات الرئيسية
  let primaryGradient = `linear-gradient(135deg, ${c.colorPrimary1} 0%, ${mixHex(c.colorPrimary1, c.colorSecondary3, 0.45)} 100%)`;
  let heroGradient = `linear-gradient(135deg, ${c.colorPrimary1} 0%, ${mixHex(c.colorPrimary1, c.colorSecondary3, 0.4)} 52%, ${c.colorSecondary3} 100%)`;
  if (ext.gradientStyle === "gold-accent") {
    primaryGradient = `linear-gradient(135deg, ${c.colorPrimary1} 0%, ${mixHex(c.colorPrimary1, c.colorPrimary2, 0.65)} 100%)`;
    heroGradient = `linear-gradient(135deg, ${c.colorPrimary1} 0%, ${mixHex(c.colorPrimary1, c.colorSecondary3, 0.3)} 60%, ${mixHex(c.colorPrimary2, "#000000", 0.15)} 100%)`;
  } else if (ext.gradientStyle === "solid") {
    primaryGradient = c.colorPrimary1;
    heroGradient = c.colorPrimary1;
  }
  root.style.setProperty("--brand-gradient-primary", primaryGradient);
  root.style.setProperty("--brand-gradient-hero", heroGradient);
  root.style.setProperty(
    "--brand-gradient-gold",
    `linear-gradient(135deg, ${c.colorPrimary2} 0%, ${mixHex(c.colorPrimary2, "#000000", 0.22)} 100%)`
  );
  root.style.setProperty(
    "--brand-gradient-sidebar",
    `linear-gradient(180deg, ${sidebarBg} 0%, ${mixHex(sidebarBg, "#000000", 0.2)} 100%)`
  );

  // الخطوط ونصف قطر الحواف (تشمل --font-sans و--font-mono لتطبيق فوري عبر Tailwind)
  const sansStack = getFontStack(ext.primaryFont);
  const monoStack = getEnglishFontStack(ext.englishFont);
  root.style.setProperty("--font-brand-sans", sansStack);
  root.style.setProperty("--font-brand-mono", monoStack);
  root.style.setProperty("--font-sans", sansStack);
  root.style.setProperty("--font-mono", monoStack);
  root.style.setProperty("--radius", `${ext.borderRadiusRem}rem`);

  // النمط الهندسي ولونه وشفافيته
  const patternHex = resolvePatternColorHex(ext.patternColor, c);
  const patternUrl = buildBrandPatternDataUrl(ext.patternStyle, patternHex, ext.patternOpacity);
  root.style.setProperty("--brand-pattern-image", patternUrl);
  root.style.setProperty("--brand-pattern-opacity", String(ext.patternOpacity));
}

export function loadLocalBrandIdentity(): BrandIdentityConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return sanitizeBrandIdentity(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveLocalBrandIdentity(config: BrandIdentityConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    if (config.extended.metaTitle.trim()) {
      window.localStorage.setItem("app_meta_title", config.extended.metaTitle.trim());
    }
  } catch {
    // ignore storage quota errors
  }
}

export function clearLocalBrandIdentity(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function validateLogoFile(file: File): { valid: boolean; error?: string } {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (!ALLOWED_IMAGE_MIMES.has(file.type) && !ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: "الملف المرفوع ليس صورة صالحة. الصيغ المسموحة: PNG, JPG, JPEG, WEBP.",
    };
  }
  if (file.size > MAX_LOGO_SIZE_BYTES) {
    return {
      valid: false,
      error: "حجم الصورة يجب ألا يتجاوز 2 ميجابايت.",
    };
  }
  return { valid: true };
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportBrandJson(config: BrandIdentityConfig): string {
  return JSON.stringify(
    {
      schema: "manarah-brand-identity",
      exportedAt: new Date().toISOString(),
      colors: config.colors,
      extended: config.extended,
    },
    null,
    2
  );
}

export function exportBrandCss(config: BrandIdentityConfig): string {
  return buildBrandCssTokens(config);
}

export function getDefaultBrandIdentity(): BrandIdentityConfig {
  return {
    colors: { ...DEFAULT_BRAND_IDENTITY.colors },
    extended: { ...DEFAULT_BRAND_IDENTITY.extended },
  };
}
