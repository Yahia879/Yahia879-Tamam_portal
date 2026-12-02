import { z } from "zod";

export const HOME_BANNER_VARIANTS = ["emerald", "teal", "amber", "rose", "navy", "mauve", "custom"] as const;
export type HomeBannerVariant = (typeof HOME_BANNER_VARIANTS)[number];
export const DEFAULT_HOME_BANNER_CUSTOM_COLOR = "#0f4c5c";
export const HOME_BANNER_HEIGHT_RANGE = { min: 110, max: 480, default: 168 } as const;
export const HOME_BANNER_WIDTH_RANGE = { min: 480, max: 1440, default: 1024 } as const;
export const HOME_BANNER_RADIUS_RANGE = { min: 0, max: 48, default: 16 } as const;

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  if (trimmed.length === 4) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function getHexContrastColor(hex: string): "#ffffff" | "#0f172a" {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return "#ffffff";
  const channels = [0, 2, 4].map((offset) => {
    const val = parseInt(normalized.slice(1 + offset, 3 + offset), 16) / 255;
    return val <= 0.03928 ? val / 12.92 : Math.pow((val + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return luminance < 0.42 ? "#ffffff" : "#0f172a";
}

export const HOME_BANNER_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const HOME_BANNER_IMAGE_MAX_MB = 5;
export const HOME_BANNER_IMAGE_MAX_BYTES = HOME_BANNER_IMAGE_MAX_MB * 1024 * 1024;

export const homeBannerImageSchema = z.object({
  url: z.string().regex(/^(?:\/uploads\/organization\/home-banner-[a-f0-9]{64}\.(?:jpg|png|webp))?$/),
  alt: z.string().trim().max(160, "الحد الأقصى لوصف الصورة ١٦٠ حرفًا."),
  layout: z.enum(["side", "cover"]),
  focus: z.enum(["left", "center", "right"]),
});
export type HomeBannerImage = z.infer<typeof homeBannerImageSchema>;

export function isValidHomeBannerUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const homeBannerSettingsSchema = z.object({
  enabled: z.boolean(),
  variant: z.enum(HOME_BANNER_VARIANTS),
  customColor: z
    .string()
    .trim()
    .refine(val => val === "" || normalizeHexColor(val) !== null, "أدخل كود لون Hex صحيح مثل #1E3A5F.")
    .nullable()
    .optional(),
  badgeText: z.string().trim().min(1, "أدخل نص الشارة.").max(60, "الحد الأقصى للشارة ٦٠ حرفاً."),
  title: z.string().trim().min(2, "أدخل العنوان الرئيسي للبانر.").max(140, "الحد الأقصى للعنوان ١٤٠ حرفاً."),
  description: z.string().trim().min(4, "أدخل وصف الإعلان أو الخدمة.").max(400, "الحد الأقصى للوصف ٤٠٠ حرف."),
  buttonText: z.string().trim().min(1, "أدخل نص الزر.").max(60, "الحد الأقصى لنص الزر ٦٠ حرفاً."),
  buttonUrl: z
    .string()
    .trim()
    .max(500, "الرابط طويل جداً.")
    .refine(isValidHomeBannerUrl, "أدخل رابطاً داخلياً يبدأ بـ / أو رابطاً خارجياً يبدأ بـ https:// أو http://."),
  secondaryNote: z.string().trim().max(160, "الحد الأقصى للملاحظة ١٦٠ حرفاً.").default(""),
  bannerHeight: z
    .number()
    .int("أدخل ارتفاعاً صحيحاً بالبكسل.")
    .min(HOME_BANNER_HEIGHT_RANGE.min, `الحد الأدنى للارتفاع ${HOME_BANNER_HEIGHT_RANGE.min} بكسل.`)
    .max(HOME_BANNER_HEIGHT_RANGE.max, `الحد الأقصى للارتفاع ${HOME_BANNER_HEIGHT_RANGE.max} بكسل.`)
    .default(HOME_BANNER_HEIGHT_RANGE.default),
  bannerWidth: z
    .number()
    .int("أدخل عرضاً صحيحاً بالبكسل.")
    .min(HOME_BANNER_WIDTH_RANGE.min, `الحد الأدنى للعرض ${HOME_BANNER_WIDTH_RANGE.min} بكسل.`)
    .max(HOME_BANNER_WIDTH_RANGE.max, `الحد الأقصى للعرض ${HOME_BANNER_WIDTH_RANGE.max} بكسل.`)
    .default(HOME_BANNER_WIDTH_RANGE.default),
  borderRadius: z
    .number()
    .int("أدخل قيمة تدوير حواف صحيحة بالبكسل.")
    .min(HOME_BANNER_RADIUS_RANGE.min, `الحد الأدنى لتدوير الحواف ${HOME_BANNER_RADIUS_RANGE.min} بكسل.`)
    .max(HOME_BANNER_RADIUS_RANGE.max, `الحد الأقصى لتدوير الحواف ${HOME_BANNER_RADIUS_RANGE.max} بكسل.`)
    .default(HOME_BANNER_RADIUS_RANGE.default),
  image: homeBannerImageSchema.nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.variant === "custom" && !normalizeHexColor(data.customColor)) {
    ctx.addIssue({
      code: "custom",
      path: ["customColor"],
      message: "اختر لوناً مخصصاً أو أدخل كود Hex صحيح مثل #1E3A5F.",
    });
  }
});

export type HomeBannerSettings = z.infer<typeof homeBannerSettingsSchema>;
export type StoredHomeBanner = HomeBannerSettings | { deleted: true };
export type HomeBannerState = "default" | "configured" | "deleted";

export const DEFAULT_HOME_BANNER: HomeBannerSettings = {
  enabled: true,
  variant: "emerald",
  customColor: null,
  badgeText: "التأهيل الرمضاني",
  title: "برنامج التأهيل الرمضاني للمساجد — مواسم",
  description:
    "بادر الآن بتسجيل احتياج مسجدك ضمن حملة التأهيل الرمضاني والخدمات الموسمية المتاحة عبر البوابة بكل يسر وسهولة.",
  buttonText: "التأهيل الرمضاني",
  buttonUrl: "/requester/mawasim",
  secondaryNote: "متاح التقديم المباشر عبر الرابط المخصص لبوابة برنامج مواسم",
  bannerHeight: HOME_BANNER_HEIGHT_RANGE.default,
  bannerWidth: HOME_BANNER_WIDTH_RANGE.default,
  borderRadius: HOME_BANNER_RADIUS_RANGE.default,
  image: null,
};

export const HOME_BANNER_PRESETS: Array<{ id: string; label: string; data: HomeBannerSettings }> = [
  {
    id: "ramadan",
    label: "حملة التأهيل الرمضاني",
    data: DEFAULT_HOME_BANNER,
  },
  {
    id: "urgent",
    label: "إعلان خدمة / نداء طارئ",
    data: {
      enabled: true,
      variant: "rose",
      customColor: null,
      badgeText: "إعلان هام وعاجل",
      title: "استقبال طلبات الاحتياج الطارئ للمساجد",
      description:
        "تتيح الجمعية الآن استقبال البلاغات والاحتياجات العاجلة للمساجد لمعالجتها بشكل فوري حسب الأولوية.",
      buttonText: "تقديم طلب عاجل",
      buttonUrl: "/request-form-dynamic",
      secondaryNote: "يُرجى إرفاق تفاصيل الاحتياج وصور الموقع لتسريع الاستجابة",
      bannerHeight: HOME_BANNER_HEIGHT_RANGE.default,
      bannerWidth: HOME_BANNER_WIDTH_RANGE.default,
      borderRadius: HOME_BANNER_RADIUS_RANGE.default,
      image: null,
    },
  },
];

function parseHomeBannerRecord(raw: unknown): Record<string, unknown> | null {
  // MariaDB returns JSON columns as text, while MySQL can return parsed values.
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
}

export function readHomeBannerSettings(raw: unknown): { state: HomeBannerState; banner: HomeBannerSettings } {
  const record = parseHomeBannerRecord(raw);
  if (!record) return { state: "default", banner: { ...DEFAULT_HOME_BANNER } };
  if (record.deleted === true) return { state: "deleted", banner: { ...DEFAULT_HOME_BANNER, enabled: false } };

  const customColor = normalizeHexColor(record.customColor);
  const rawVariant = HOME_BANNER_VARIANTS.includes(record.variant as HomeBannerVariant)
    ? (record.variant as HomeBannerVariant)
    : DEFAULT_HOME_BANNER.variant;
  const variant = rawVariant === "custom" && !customColor ? DEFAULT_HOME_BANNER.variant : rawVariant;
  const pickString = (key: keyof HomeBannerSettings, fallback: string) => {
    const val = record[key];
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : fallback;
  };
  const pickInt = (val: unknown, range: { min: number; max: number; default: number }) => {
    if (typeof val !== "number" || !Number.isFinite(val)) return range.default;
    const rounded = Math.round(val);
    return rounded >= range.min && rounded <= range.max ? rounded : range.default;
  };
  const buttonUrlRaw = typeof record.buttonUrl === "string" ? record.buttonUrl.trim() : "";
  const image = homeBannerImageSchema.safeParse(record.image);

  const banner = {
    enabled: typeof record.enabled === "boolean" ? record.enabled : DEFAULT_HOME_BANNER.enabled,
    variant,
    customColor,
    badgeText: pickString("badgeText", DEFAULT_HOME_BANNER.badgeText),
    title: pickString("title", DEFAULT_HOME_BANNER.title),
    description: pickString("description", DEFAULT_HOME_BANNER.description),
    buttonText: pickString("buttonText", DEFAULT_HOME_BANNER.buttonText),
    buttonUrl: isValidHomeBannerUrl(buttonUrlRaw) ? buttonUrlRaw : DEFAULT_HOME_BANNER.buttonUrl,
    secondaryNote:
      typeof record.secondaryNote === "string" ? record.secondaryNote.trim() : DEFAULT_HOME_BANNER.secondaryNote,
    bannerHeight: pickInt(record.bannerHeight, HOME_BANNER_HEIGHT_RANGE),
    bannerWidth: pickInt(record.bannerWidth, HOME_BANNER_WIDTH_RANGE),
    borderRadius: pickInt(record.borderRadius, HOME_BANNER_RADIUS_RANGE),
    image: image.success && image.data.url ? image.data : null,
  };
  return { state: "configured", banner };
}

export function resolveHomeBanner(raw: unknown): HomeBannerSettings {
  return readHomeBannerSettings(raw).banner;
}

export const HOME_BANNER_PERMISSIONS = [
  {
    id: "settings_home_banner.view",
    action: "view",
    nameAr: "عرض إعدادات بانر الصفحة الرئيسية",
    nameEn: "View Home Banner Settings",
    description: "عرض صفحة إعدادات البانر والإعلانات البارزة في الصفحة الرئيسية",
  },
  {
    id: "settings_home_banner.edit",
    action: "edit",
    nameAr: "تعديل وتخصيص بانر الصفحة الرئيسية",
    nameEn: "Edit Home Banner Settings",
    description: "تعديل محتوى البانر والزر والرابط المباشر وتفعيل أو إخفاء ظهوره",
  },
  {
    id: "settings_home_banner.delete",
    action: "delete",
    nameAr: "حذف بانر الصفحة الرئيسية",
    nameEn: "Delete Home Banner",
    description: "حذف الإعلان الحالي وإزالته من صفحات العرض",
  },
] as const;

export const HOME_BANNER_PERMISSION_IDS: string[] = HOME_BANNER_PERMISSIONS.map(p => p.id);

export function isHomeBannerPermission(permission: string): boolean {
  return permission === "settings_home_banner" || permission.startsWith("settings_home_banner.");
}

export function canViewHomeBannerSettings(permissions?: readonly string[]): boolean {
  return permissions?.some(permission => HOME_BANNER_PERMISSION_IDS.includes(permission)) ?? false;
}
