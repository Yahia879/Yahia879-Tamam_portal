import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import type { HomeBannerTextField } from "@/components/HomeAnnouncementBanner";
import { HomeBannerPreview } from "@/components/HomeBannerPreview";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAnyPermission, usePermission } from "@/hooks/usePermission";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  DEFAULT_HOME_BANNER,
  DEFAULT_HOME_BANNER_CUSTOM_COLOR,
  DEFAULT_HOME_BANNER_DIMENSIONS,
  HOME_BANNER_IMAGE_MAX_BYTES,
  HOME_BANNER_IMAGE_MAX_MB,
  HOME_BANNER_IMAGE_TYPES,
  HOME_BANNER_PERMISSION_IDS,
  HOME_BANNER_VARIANTS,
  homeBannerCustomColorSchema,
  homeBannerDimensionsSchema,
  homeBannerFontSizeSchema,
  homeBannerSettingsSchema,
  isValidHomeBannerUrl,
  type HomeBannerFontField,
  type HomeBannerImage,
  type HomeBannerSettings as HomeBannerConfig,
  type HomeBannerState,
  type HomeBannerVariant,
} from "@shared/homeBanner";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Columns2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Loader2,
  Megaphone,
  Minus,
  Monitor,
  Palette,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";

type EditorTab = "content" | "appearance" | "layout";

const EDITOR_TABS: Array<{ id: EditorTab; label: string; icon: typeof FileText }> = [
  { id: "content", label: "المحتوى والرابط", icon: FileText },
  { id: "appearance", label: "المظهر والصورة", icon: Palette },
  { id: "layout", label: "الأبعاد والخطوط", icon: SlidersHorizontal },
];

const VARIANT_OPTIONS: Array<{
  value: Exclude<HomeBannerVariant, "custom">;
  label: string;
  hint: string;
  swatch: string;
  previewBar: string;
}> = [
  {
    value: "emerald",
    label: "زمردي",
    hint: "حملات ومواسم",
    swatch: "bg-emerald-600",
    previewBar: "from-emerald-600 to-teal-600",
  },
  {
    value: "navy",
    label: "أزرق بحري",
    hint: "إعلان رسمي",
    swatch: "bg-blue-800",
    previewBar: "from-blue-800 to-sky-700",
  },
  {
    value: "purple",
    label: "موف",
    hint: "تنبيه ومبادرات",
    swatch: "bg-purple-700",
    previewBar: "from-purple-600 to-violet-700",
  },
  {
    value: "rose",
    label: "أحمر",
    hint: "عاجل وطارئ",
    swatch: "bg-rose-600",
    previewBar: "from-rose-600 to-red-600",
  },
];

const QUICK_LINKS = [
  { label: "بوابة مواسم", url: "/requester/mawasim" },
  { label: "طلب خدمة جديد", url: "/request-form-dynamic" },
  { label: "تسجيل المستفيدين", url: "/register" },
];

const IMAGE_LAYOUT_OPTIONS = [
  { value: "side", label: "بجانب النص", description: "صورة مستقلة والنص بجانبها", icon: Columns2 },
  { value: "cover", label: "خلف النص", description: "صورة ممتدة والنص فوقها", icon: ImageIcon },
] as const;

const PREVIEW_SIZES = [
  { value: "wide", label: "لابتوب", icon: Monitor, width: 1366, height: 768 },
  { value: "mobile", label: "موبايل", icon: Smartphone, width: 390, height: 844 },
] as const;

const DEFAULT_IMAGE: HomeBannerImage = { url: "", alt: "", layout: "side", focus: "center" };
const BANNER_TEMPLATE_FIELDS = [
  "variant",
  "customColor",
  "badgeText",
  "title",
  "description",
  "buttonText",
  "buttonUrl",
  "secondaryNote",
] as const;

export function matchesBannerTemplate(a: HomeBannerConfig, b: HomeBannerConfig): boolean {
  return BANNER_TEMPLATE_FIELDS.every((key) => (a[key] ?? "") === (b[key] ?? ""));
}

export function shouldConfirmBannerPresetOverwrite(
  draft: HomeBannerConfig,
  savedBanner: HomeBannerConfig,
  hasDraftEdits: boolean,
  targetPreset: HomeBannerConfig,
): boolean {
  if (matchesBannerTemplate(draft, targetPreset)) return false;
  if (hasDraftEdits && !matchesBannerTemplate(draft, savedBanner)) return true;
  return !HOME_BANNER_PRESETS.some((preset) => matchesBannerTemplate(draft, preset.data));
}

const FONT_CONTROLS: Array<{ key: HomeBannerFontField; label: string }> = [
  { key: "title", label: "العنوان الرئيسي" },
  { key: "description", label: "الوصف" },
  { key: "badgeText", label: "الشارة العلوية" },
  { key: "buttonText", label: "نص الزر" },
  { key: "secondaryNote", label: "الملاحظة الإضافية" },
];

function getDefaultFontSize(key: HomeBannerFontField, hasImage: boolean, isCover: boolean): number {
  switch (key) {
    case "title":
      return hasImage ? 30 : 20;
    case "description":
      return isCover ? 16 : 14;
    case "badgeText":
      return 12;
    case "buttonText":
      return 14;
    case "secondaryNote":
      return 12;
  }
}

function parseDigits(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, "");
  return digits === "" ? null : Number.parseInt(digits, 10);
}

const HEIGHT_PRESETS = [
  { label: "تلقائي", value: 0 },
  { label: "مدمج", value: 240 },
  { label: "متوسط", value: 320 },
  { label: "كبير", value: 400 },
] as const;

const RADIUS_PRESETS = [
  { label: "حاد", value: 0 },
  { label: "خفيف", value: 12 },
  { label: "ناعم", value: 24 },
  { label: "دائري", value: 32 },
] as const;

const PREVIEW_FIELD_INPUT_ID: Record<HomeBannerTextField, string> = {
  badgeText: "banner-badge",
  title: "banner-title",
  description: "banner-description",
  secondaryNote: "banner-note",
  buttonText: "banner-button-text",
};

type PendingBannerImage = {
  file: File;
  previewUrl: string;
  mimeType: (typeof HOME_BANNER_IMAGE_TYPES)[number];
};

function readImageBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject();
    reader.readAsDataURL(file);
  });
}

function LayoutThumbnail({ layout }: { layout: "side" | "cover" }) {
  if (layout === "side") {
    return (
      <div aria-hidden="true" className="grid h-9 w-full grid-cols-[1.2fr_1fr] gap-1 rounded-lg border border-border/70 bg-muted/40 p-1.5">
        <div className="flex flex-col justify-center gap-1">
          <span className="h-1 w-3/4 rounded-full bg-current opacity-50" />
          <span className="h-1 w-full rounded-full bg-current opacity-25" />
          <span className="h-1.5 w-1/2 rounded bg-primary/70" />
        </div>
        <div className="rounded bg-primary/20 ring-1 ring-primary/30" />
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="relative flex h-9 w-full flex-col justify-center gap-1 overflow-hidden rounded-lg border border-border/70 bg-slate-800 p-1.5">
      <div className="absolute inset-0 bg-gradient-to-l from-slate-900/90 via-slate-800/60 to-primary/40" />
      <span className="relative h-1 w-2/3 rounded-full bg-white/80" />
      <span className="relative h-1 w-1/2 rounded-full bg-white/50" />
    </div>
  );
}

export default function HomeBannerSettings() {
  const canView = useAnyPermission(HOME_BANNER_PERMISSION_IDS);
  const canEdit = usePermission("settings_home_banner.edit");
  const utils = trpc.useUtils();
  const { data: settings, isLoading, refetch } = trpc.organization.getHomeBannerSettings.useQuery(undefined, {
    enabled: canView,
  });

  const [activeTab, setActiveTab] = useState<EditorTab>("content");
  const [editedBanner, setDraft] = useState<HomeBannerConfig | null>(null);
  const [pendingImage, setPendingImage] = useState<PendingBannerImage | null>(null);
  const [imageError, setImageError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [previewSize, setPreviewSize] = useState<"wide" | "mobile">(() =>
    typeof window !== "undefined" && window.matchMedia?.("(max-width: 639px)")?.matches ? "mobile" : "wide",
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const bannerState = settings?.state ?? "default";
  const savedBanner = bannerState === "deleted" ? DEFAULT_HOME_BANNER : settings?.banner ?? DEFAULT_HOME_BANNER;
  const draft = editedBanner ?? savedBanner;
  const dimensions = draft.dimensions ?? DEFAULT_HOME_BANNER_DIMENSIONS;
  const device = previewSize === "wide" ? PREVIEW_SIZES[0] : PREVIEW_SIZES[1];
  const image = draft.image;
  const imageSrc = pendingImage?.previewUrl ?? image?.url;
  const hasUnsavedChanges = editedBanner !== null || pendingImage !== null;
  const canSave = Boolean(settings) && canEdit;

  const isDirty = useMemo(() => {
    if (pendingImage) return true;
    if (!editedBanner) return false;
    return JSON.stringify(editedBanner) !== JSON.stringify(savedBanner);
  }, [editedBanner, pendingImage, savedBanner]);

  const fieldErrors = useMemo(() => {
    const titleLen = draft.title.trim().length;
    const descLen = draft.description.trim().length;
    const badgeLen = draft.badgeText.trim().length;
    const btnLen = draft.buttonText.trim().length;
    const urlValid = isValidHomeBannerUrl(draft.buttonUrl);
    return {
      title: titleLen < 2 ? "العنوان يجب أن يكون حرفين على الأقل." : "",
      description: descLen < 4 ? "الوصف يجب أن يكون ٤ أحرف على الأقل." : "",
      badgeText: badgeLen < 1 ? "أدخل نص الشارة." : "",
      buttonText: btnLen < 1 ? "أدخل نص الزر." : "",
      buttonUrl: !urlValid ? "أدخل رابطاً داخلياً يبدأ بـ / أو رابطاً خارجياً يبدأ بـ https://." : "",
    };
  }, [draft.badgeText, draft.buttonText, draft.buttonUrl, draft.description, draft.title]);

  const hasContentErrors = Object.values(fieldErrors).some(Boolean);
  const hasCustomFonts = Boolean(draft.fontSizes && Object.keys(draft.fontSizes).length > 0);

  useEffect(() => () => {
    if (pendingImage) URL.revokeObjectURL(pendingImage.previewUrl);
  }, [pendingImage]);

  useEffect(() => {
    if (!isDirty || typeof window === "undefined") return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  function editBanner(changes: Partial<HomeBannerConfig>) {
    setDraft(current => ({ ...(current ?? draft), ...changes }));
  }

  function discardChanges() {
    setDraft(null);
    setPendingImage(null);
    setImageError("");
    toast.info("تم التراجع عن التعديلات غير المحفوظة.");
  }

  function applySavedBanner(banner: HomeBannerConfig, state: HomeBannerState) {
    utils.organization.getHomeBannerSettings.setData(undefined, { banner, state });
    utils.organization.getHomeBanner.setData(undefined, banner);
    setDraft(null);
    setPendingImage(null);
    setImageError("");
    void utils.organization.getHomeBannerSettings.invalidate();
    void utils.organization.getHomeBanner.invalidate();
    void utils.organization.getSettings.invalidate();
  }

  const updateMutation = trpc.organization.updateHomeBanner.useMutation({
    onSuccess: saved => {
      applySavedBanner(saved, "configured");
      toast.success("تم حفظ إعدادات بانر الصفحة الرئيسية بنجاح.");
    },
    onError: error => {
      toast.error(error.message || "حدث خطأ أثناء حفظ إعدادات البانر.");
    },
  });
  const canChangeDraft = canSave && !isSaving;

  function selectImage(file?: File) {
    if (!file || !canChangeDraft) return;
    const mimeType = HOME_BANNER_IMAGE_TYPES.find(type => type === file.type);
    if (!mimeType || !file.size || file.size > HOME_BANNER_IMAGE_MAX_BYTES) {
      setImageError(`اختر صورة بصيغة JPG أو PNG أو WebP بحجم لا يتجاوز ${HOME_BANNER_IMAGE_MAX_MB} ميغابايت.`);
      return;
    }
    editBanner({ image: image ?? DEFAULT_IMAGE });
    setPendingImage({ file, mimeType, previewUrl: URL.createObjectURL(file) });
    setImageError("");
  }

  function removeImage() {
    editBanner({ image: null });
    setPendingImage(null);
    setImageError("");
  }

  const directShareUrl = (() => {
    const raw = draft.buttonUrl.trim();
    if (!raw) return "";
    if (/^https?:\/\//i.test(raw)) return raw;
    if (typeof window !== "undefined" && window.location?.origin) {
      return `${window.location.origin}${raw.startsWith("/") ? raw : `/${raw}`}`;
    }
    return raw;
  })();

  const handleCopyDirectLink = async () => {
    if (!directShareUrl) return;
    try {
      await navigator.clipboard.writeText(directShareUrl);
      setCopiedLink(true);
      toast.success("تم نسخ الرابط المباشر بنجاح.");
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error("تعذر نسخ الرابط تلقائياً، يمكنك نسخه من الحقل.");
    }
  };

  function updateDimension(key: "minHeightPx" | "mobileMinHeightPx" | "radiusPx", next: number) {
    const clamped = Number.isFinite(next) ? Math.max(0, Math.round(next)) : 0;
    editBanner({
      dimensions: key === "radiusPx"
        ? { ...dimensions, radiusPx: clamped }
        : {
            ...dimensions,
            widthPx: DEFAULT_HOME_BANNER_DIMENSIONS.widthPx,
            maxHeightPx: 0,
            mobileMinHeightPx: dimensions.mobileMinHeightPx ?? dimensions.minHeightPx,
            [key]: clamped,
          },
    });
  }

  function renderDimensionInput(key: "minHeightPx" | "mobileMinHeightPx" | "radiusPx") {
    const value = dimensions[key] ?? (key === "mobileMinHeightPx" ? dimensions.minHeightPx : 0);
    const isInvalid = !homeBannerDimensionsSchema.shape[key].safeParse(value).success;
    return (
      <div
        dir="ltr"
        className={cn(
          "flex h-9 items-center overflow-hidden rounded-xl border bg-background shadow-2xs transition-colors focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50",
          isInvalid ? "border-destructive" : "border-input",
          !canChangeDraft && "opacity-60",
        )}
      >
        <input
          id={`preview-banner-${key}`}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          dir="ltr"
          disabled={!canChangeDraft}
          aria-invalid={isInvalid}
          value={Number.isFinite(value) ? String(value) : "0"}
          onChange={event => {
            const parsed = parseDigits(event.currentTarget.value);
            updateDimension(key, parsed ?? 0);
          }}
          className="h-full w-full min-w-0 bg-transparent px-3 text-center text-sm tabular-nums outline-none disabled:cursor-not-allowed"
        />
        <span className="flex h-full shrink-0 items-center border-s border-border/70 bg-muted/50 px-2.5 text-[11px] font-medium text-muted-foreground select-none">
          px
        </span>
      </div>
    );
  }

  function updateFontSize(key: HomeBannerFontField, next: number | undefined, clampRange = true) {
    const fontSizes = { ...draft.fontSizes };
    if (next === undefined || !Number.isFinite(next)) {
      delete fontSizes[key];
    } else {
      const rounded = Math.round(next);
      fontSizes[key] = clampRange ? Math.min(72, Math.max(10, rounded)) : rounded;
    }
    editBanner({ fontSizes });
  }

  const handleSaveRef = useRef<() => Promise<void>>(async () => {});
  const handleSave = async () => {
    if (!canChangeDraft || isLoading) return;
    const candidate: HomeBannerConfig = draft.variant === "custom"
      ? draft
      : {
          ...draft,
          customColor: homeBannerCustomColorSchema.safeParse(draft.customColor).success ? draft.customColor : undefined,
        };
    const parsed = homeBannerSettingsSchema.safeParse(candidate);
    if (!parsed.success) {
      const issuePath = parsed.error.issues[0]?.path[0];
      setActiveTab(issuePath === "customColor" ? "appearance" : "content");
      toast.error(parsed.error.issues[0]?.message ?? "راجع إعدادات الإعلان قبل الحفظ.");
      return;
    }
    setSaving(true);
    try {
      if (pendingImage) {
        const base64 = await readImageBase64(pendingImage.file).catch(() => "");
        if (!base64) {
          toast.error("تعذّرت قراءة الصورة. أعد اختيار الملف وحاول مرة أخرى.");
          return;
        }
        await updateMutation.mutateAsync({
          ...parsed.data,
          imageUpload: { mimeType: pendingImage.mimeType, base64 },
        });
      } else {
        await updateMutation.mutateAsync(parsed.data);
      }
    } catch {
      // The mutation displays any server-side error.
    } finally {
      setSaving(false);
    }
  };
  handleSaveRef.current = handleSave;

  useEffect(() => {
    if (!canSave || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleSaveRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canSave]);

  function focusEditorField(field: HomeBannerTextField) {
    setActiveTab("content");
    const inputId = PREVIEW_FIELD_INPUT_ID[field];
    const focusInput = () => {
      const el = document.getElementById(inputId);
      if (el) {
        el.focus();
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(focusInput);
    }
  }

  if (!canView) {
    return (
      <main dir="rtl" className="mx-auto max-w-2xl p-6">
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-6 text-destructive">
            <AlertCircle className="size-5 shrink-0" />
            <p className="text-sm font-medium">ليس لديك صلاحية الوصول إلى إعدادات بانر الصفحة الرئيسية.</p>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main dir="rtl" className="min-h-dvh bg-muted/30">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <div className="mx-auto flex max-w-[100rem] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button asChild variant="outline" size="icon" className="shrink-0 rounded-xl">
              <Link href="/settings" aria-label="العودة للإعدادات">
                <ArrowRight className="size-5" />
              </Link>
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-base font-bold sm:text-xl">محرر بانر الصفحة الرئيسية</h1>
                {settings && (
                  isDirty ? (
                    <Badge variant="outline" className="gap-1.5 border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                      <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
                      تعديلات غير محفوظة
                    </Badge>
                  ) : bannerState === "deleted" ? (
                    <Badge variant="secondary">محذوف</Badge>
                  ) : draft.enabled ? (
                    <Badge variant="outline" className="gap-1 border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                      <Eye className="size-3" />
                      ظاهر للزوار
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="gap-1">
                      <EyeOff className="size-3" />
                      مخفي
                    </Badge>
                  )
                )}
              </div>
              <p className="hidden text-xs text-muted-foreground sm:block">
                خصّص إعلان الصفحة الرئيسية وعاينه مباشرة على اللابتوب والجوال قبل الحفظ.
              </p>
            </div>
          </div>

          {canSave && (
            <div className="flex flex-wrap items-center gap-2">
              {isDirty && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={discardChanges}
                  disabled={!canChangeDraft}
                  className="gap-1.5 rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Undo2 className="size-4" />
                  <span>تراجع</span>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setDraft({
                    ...DEFAULT_HOME_BANNER,
                    dimensions: { ...DEFAULT_HOME_BANNER_DIMENSIONS, mobileMinHeightPx: 0 },
                    fontSizes: {},
                  });
                  setPendingImage(null);
                  setImageError("");
                  toast.info("تمت استعادة الإعدادات الافتراضية — اضغط حفظ التعديلات لاعتمادها.");
                }}
                disabled={!canChangeDraft}
                className="gap-1.5 rounded-xl cursor-pointer"
              >
                <RotateCcw className="size-4" />
                <span>استعادة الافتراضي</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSave}
                disabled={!canChangeDraft}
                title="حفظ التعديلات (Ctrl + S)"
                className={cn(
                  "gap-1.5 rounded-xl font-bold shadow-xs cursor-pointer",
                  isDirty && "ring-2 ring-primary/30",
                )}
              >
                {isSaving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                <span>{isSaving ? "جارٍ الحفظ…" : bannerState === "deleted" ? "حفظ البانر" : "حفظ التعديلات"}</span>
              </Button>
            </div>
          )}
        </div>
      </header>

      <div className="p-3 sm:p-5">
        {!canSave && settings && bannerState !== "deleted" && (
          <Alert className="mx-auto mb-4 max-w-[100rem] border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20">
            <AlertCircle className="size-4 text-amber-600" />
            <AlertDescription className="text-xs sm:text-sm">
              تعديل محتوى البانر يتطلب صلاحية «تعديل وتخصيص بانر الصفحة الرئيسية».
            </AlertDescription>
          </Alert>
        )}

        {isLoading ? (
          <Card className="mx-auto max-w-[100rem]">
            <CardContent className="flex items-center justify-center gap-3 py-12 text-muted-foreground">
              <Loader2 className="size-5 animate-spin text-primary" />
              <span className="text-sm">جارٍ تحميل إعدادات البانر…</span>
            </CardContent>
          </Card>
        ) : !settings ? (
          <Alert variant="destructive" className="mx-auto max-w-[100rem]">
            <AlertCircle className="size-4" />
            <AlertDescription className="flex items-center gap-3">
              <span>تعذّر تحميل إعدادات البانر.</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>إعادة المحاولة</Button>
            </AlertDescription>
          </Alert>
        ) : bannerState === "deleted" && !canSave ? (
          <Card className="mx-auto max-w-2xl border-dashed">
            <CardContent className="flex items-center justify-center gap-3 p-8 text-sm text-muted-foreground">
              <Megaphone className="size-5 shrink-0" />
              لا يوجد بانر في الصفحة الرئيسية حاليًا.
            </CardContent>
          </Card>
        ) : (
          <div className="mx-auto grid max-w-[100rem] items-start gap-4 lg:grid-cols-[minmax(22rem,28rem)_minmax(0,1fr)] lg:gap-6">
            {/* Live Preview Column */}
            <section
              aria-labelledby="banner-preview-title"
              className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm lg:sticky lg:top-[5.25rem] lg:col-start-2 lg:row-start-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className={cn("size-2 rounded-full", draft.enabled ? "bg-emerald-500" : "bg-muted-foreground/40")} />
                  <h2 id="banner-preview-title" className="text-sm font-bold">معاينة حية</h2>
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    ({device.width} × {device.height})
                  </span>
                </div>
                <div className="flex rounded-xl border bg-background p-0.5 shadow-2xs" role="group" aria-label="حجم المعاينة">
                  {PREVIEW_SIZES.map(({ value, label, icon: Icon }) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={previewSize === value ? "secondary" : "ghost"}
                      aria-pressed={previewSize === value}
                      onClick={() => setPreviewSize(value)}
                      className="h-8 gap-1.5 rounded-lg px-3 text-xs cursor-pointer"
                    >
                      <Icon aria-hidden="true" className="size-3.5" />
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="relative bg-muted/40 p-3 sm:p-5">
                <div className="relative mx-auto w-full">
                  <HomeBannerPreview
                    banner={{
                      ...draft,
                      dimensions: {
                        widthPx: homeBannerDimensionsSchema.shape.widthPx.safeParse(dimensions.widthPx).data
                          ?? DEFAULT_HOME_BANNER_DIMENSIONS.widthPx,
                        minHeightPx: homeBannerDimensionsSchema.shape.minHeightPx.safeParse(dimensions.minHeightPx).data
                          ?? DEFAULT_HOME_BANNER_DIMENSIONS.minHeightPx,
                        mobileMinHeightPx: homeBannerDimensionsSchema.shape.mobileMinHeightPx.safeParse(dimensions.mobileMinHeightPx).data,
                        maxHeightPx: homeBannerDimensionsSchema.shape.maxHeightPx.safeParse(dimensions.maxHeightPx).data,
                        radiusPx: homeBannerDimensionsSchema.shape.radiusPx.safeParse(dimensions.radiusPx).data
                          ?? DEFAULT_HOME_BANNER_DIMENSIONS.radiusPx,
                      },
                    }}
                    imageUrl={pendingImage?.previewUrl}
                    width={device.width}
                    height={device.height}
                    onEditText={canChangeDraft ? focusEditorField : undefined}
                  />

                  {!draft.enabled && (
                    <div className="pointer-events-none absolute inset-x-3 top-3 flex justify-center">
                      <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-amber-300/80 bg-background/95 px-3.5 py-2 text-xs shadow-md backdrop-blur">
                        <EyeOff className="size-4 text-amber-600" aria-hidden="true" />
                        <span className="font-semibold text-foreground">البانر مخفي حالياً عن الزوار</span>
                        {canChangeDraft && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => editBanner({ enabled: true })}
                            className="h-7 rounded-lg px-2.5 text-xs cursor-pointer"
                          >
                            إظهار البانر
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <p aria-live="polite" className="mt-2 text-center text-xs text-muted-foreground empty:hidden">
                  {!draft.enabled
                    ? "البانر مخفي في الصفحة الرئيسية."
                    : canChangeDraft
                      ? "اضغط على أي نص أو زر داخل المعاينة للانتقال مباشرة إلى حقل تحريره."
                      : null}
                </p>
              </div>
            </section>

            {/* Editor Column */}
            <section aria-label="أدوات تحرير البانر" className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1 [&_input]:scroll-mt-36 [&_textarea]:scroll-mt-36">
              {/* Always-visible Visibility Switch Card */}
              <div className={cn(
                "flex items-center justify-between gap-3 rounded-2xl border p-4 shadow-2xs transition-colors",
                draft.enabled
                  ? "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                  : "border-border/70 bg-card",
              )}>
                <div className="flex items-start gap-3">
                  <span className={cn(
                    "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl",
                    draft.enabled ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground",
                  )}>
                    {draft.enabled ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                  </span>
                  <div className="space-y-0.5">
                    <Label htmlFor="banner-enabled" className="cursor-pointer text-sm font-bold">
                      تفعيل البانر في الصفحة الرئيسية
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {draft.enabled ? "يظهر الإعلان أعلى الصفحة الرئيسية لجميع الزوار." : "البانر مخفي مؤقتاً ولن يظهر للزوار حتى تعيد تفعيله."}
                    </p>
                  </div>
                </div>
                <Switch
                  id="banner-enabled"
                  checked={draft.enabled}
                  disabled={!canChangeDraft}
                  onCheckedChange={checked => editBanner({ enabled: checked })}
                  className="cursor-pointer"
                />
              </div>

              {/* Segmented Tab Bar */}
              <div
                role="tablist"
                aria-label="أقسام تحرير البانر"
                className="grid grid-cols-3 gap-1 rounded-2xl border bg-muted/60 p-1 shadow-2xs"
              >
                {EDITOR_TABS.map(({ id, label, icon: Icon }) => {
                  const selected = activeTab === id;
                  const showWarningDot = id === "content" && hasContentErrors;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      id={`tab-${id}`}
                      aria-selected={selected}
                      aria-controls={`panel-${id}`}
                      onClick={() => setActiveTab(id)}
                      className={cn(
                        "relative flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer sm:text-sm",
                        selected
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="size-3.5 shrink-0 sm:size-4" aria-hidden="true" />
                      <span className="truncate">{label}</span>
                      {showWarningDot && (
                        <span aria-label="يوجد حقول تتطلب مراجعة" className="size-1.5 shrink-0 rounded-full bg-destructive" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Content & Link */}
              <div
                id="panel-content"
                role="tabpanel"
                aria-labelledby="tab-content"
                hidden={activeTab !== "content"}
                className={cn("space-y-4", activeTab !== "content" && "hidden")}
              >
                <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                  <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-3">
                    <CardTitle className="text-base font-bold">نصوص الإعلان</CardTitle>
                    <CardDescription className="text-xs">اكتب رسالة واضحة ومختصرة تجذب الزوار.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 p-4 sm:p-5">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="banner-title">العنوان الرئيسي</Label>
                        <span className="text-xs tabular-nums text-muted-foreground" dir="ltr">{draft.title.length} / 140</span>
                      </div>
                      <Input
                        id="banner-title"
                        disabled={!canChangeDraft}
                        maxLength={140}
                        aria-invalid={Boolean(fieldErrors.title)}
                        value={draft.title}
                        onChange={e => editBanner({ title: e.target.value })}
                        placeholder="مثال: برنامج التأهيل الرمضاني للمساجد — مواسم"
                        className="h-10 rounded-xl"
                      />
                      {fieldErrors.title && <p className="text-xs text-destructive">{fieldErrors.title}</p>}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="banner-description">الوصف</Label>
                        <span className="text-xs tabular-nums text-muted-foreground" dir="ltr">{draft.description.length} / 400</span>
                      </div>
                      <Textarea
                        id="banner-description"
                        disabled={!canChangeDraft}
                        maxLength={400}
                        rows={3}
                        aria-invalid={Boolean(fieldErrors.description)}
                        value={draft.description}
                        onChange={e => editBanner({ description: e.target.value })}
                        placeholder="اكتب وصفاً موجزاً وواضحاً للخدمة أو الإعلان الطارئ..."
                        className="rounded-xl"
                      />
                      {fieldErrors.description && <p className="text-xs text-destructive">{fieldErrors.description}</p>}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="banner-badge">نص الشارة العلوية</Label>
                          <span className="text-[11px] tabular-nums text-muted-foreground" dir="ltr">{draft.badgeText.length}/60</span>
                        </div>
                        <Input
                          id="banner-badge"
                          disabled={!canChangeDraft}
                          maxLength={60}
                          aria-invalid={Boolean(fieldErrors.badgeText)}
                          value={draft.badgeText}
                          onChange={e => editBanner({ badgeText: e.target.value })}
                          placeholder="مثال: التأهيل الرمضاني"
                          className="h-10 rounded-xl"
                        />
                        {fieldErrors.badgeText && <p className="text-xs text-destructive">{fieldErrors.badgeText}</p>}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="banner-button-text">نص الزر</Label>
                          <span className="text-[11px] tabular-nums text-muted-foreground" dir="ltr">{draft.buttonText.length}/60</span>
                        </div>
                        <Input
                          id="banner-button-text"
                          disabled={!canChangeDraft}
                          maxLength={60}
                          aria-invalid={Boolean(fieldErrors.buttonText)}
                          value={draft.buttonText}
                          onChange={e => editBanner({ buttonText: e.target.value })}
                          placeholder="مثال: التأهيل الرمضاني"
                          className="h-10 rounded-xl"
                        />
                        {fieldErrors.buttonText && <p className="text-xs text-destructive">{fieldErrors.buttonText}</p>}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="banner-note">ملاحظة إضافية أسفل الوصف (اختياري)</Label>
                        <span className="text-[11px] tabular-nums text-muted-foreground" dir="ltr">{draft.secondaryNote.length}/160</span>
                      </div>
                      <Input
                        id="banner-note"
                        disabled={!canChangeDraft}
                        maxLength={160}
                        value={draft.secondaryNote}
                        onChange={e => editBanner({ secondaryNote: e.target.value })}
                        placeholder="مثال: متاح التقديم المباشر عبر الرابط المخصص"
                        className="h-10 rounded-xl"
                      />
                    </div>
                  </CardContent>
                </Card>

                <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                  <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-3">
                    <CardTitle className="flex items-center gap-2 text-base font-bold">
                      <Link2 className="size-4 text-primary" />
                      الرابط المباشر عند الضغط على الزر
                    </CardTitle>
                    <CardDescription className="text-xs">أدخل مساراً داخلياً يبدأ بـ / أو رابطاً خارجياً كاملاً.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 p-4 sm:p-5">
                    <div className="flex items-center gap-2">
                      <Input
                        id="banner-url"
                        dir="ltr"
                        disabled={!canChangeDraft}
                        maxLength={500}
                        aria-invalid={Boolean(fieldErrors.buttonUrl)}
                        value={draft.buttonUrl}
                        onChange={e => editBanner({ buttonUrl: e.target.value })}
                        placeholder="/requester/mawasim"
                        className="h-9 min-w-0 flex-1 rounded-xl font-mono text-xs sm:text-sm text-left"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!directShareUrl}
                        onClick={handleCopyDirectLink}
                        className="h-9 shrink-0 gap-1.5 rounded-xl px-3 text-xs cursor-pointer"
                      >
                        {copiedLink ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                        <span>{copiedLink ? "تم النسخ" : "نسخ الرابط المباشر"}</span>
                      </Button>
                    </div>
                    {fieldErrors.buttonUrl && <p className="text-xs text-destructive">{fieldErrors.buttonUrl}</p>}

                    {directShareUrl && !fieldErrors.buttonUrl && (
                      <p className="truncate rounded-lg bg-muted/50 px-2.5 py-1.5 text-[11px] text-muted-foreground" title={directShareUrl}>
                        الرابط الكامل: <span dir="ltr" className="font-mono font-medium text-foreground">{directShareUrl}</span>
                      </p>
                    )}

                    {canSave && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[11px] font-medium text-muted-foreground">روابط سريعة:</span>
                        {QUICK_LINKS.map(item => {
                          const selected = draft.buttonUrl.trim() === item.url;
                          return (
                            <Button
                              key={item.url}
                              type="button"
                              size="sm"
                              variant={selected ? "secondary" : "outline"}
                              disabled={!canChangeDraft}
                              onClick={() => editBanner({ buttonUrl: item.url })}
                              className={cn(
                                "h-7 gap-1 rounded-lg px-2.5 text-[11px] cursor-pointer",
                                selected && "border-primary/40 bg-primary/10 text-primary",
                              )}
                            >
                              {selected && <Check className="size-3" />}
                              {item.label}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Tab 2: Appearance & Image */}
              <div
                id="panel-appearance"
                role="tabpanel"
                aria-labelledby="tab-appearance"
                hidden={activeTab !== "appearance"}
                className={cn("space-y-4", activeTab !== "appearance" && "hidden")}
              >
                <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                  <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-3">
                    <CardTitle className="text-base font-bold">لون البانر</CardTitle>
                    <CardDescription className="text-xs">اختر الهوية اللونية المناسبة لنوع الإعلان.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 p-4 sm:p-5">
                    <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="لون البانر">
                      {VARIANT_OPTIONS.filter(opt => HOME_BANNER_VARIANTS.includes(opt.value)).map(opt => {
                        const active = draft.variant === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={!canChangeDraft}
                            aria-pressed={active}
                            onClick={() => editBanner({ variant: opt.value })}
                            className={cn(
                              "relative flex flex-col gap-2 rounded-xl border p-3 text-start transition-all cursor-pointer",
                              active
                                ? "border-primary bg-primary/5 text-foreground ring-1 ring-primary/30 shadow-2xs"
                                : "border-border/70 bg-background text-muted-foreground hover:border-border",
                            )}
                          >
                            <div className={cn("h-2 w-full rounded-full bg-gradient-to-l", opt.previewBar)} />
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className={cn("size-3 shrink-0 rounded-full", opt.swatch)} />
                                <div>
                                  <span className="block text-xs font-bold text-foreground">{opt.label}</span>
                                  <span className="block text-[11px] text-muted-foreground">{opt.hint}</span>
                                </div>
                              </div>
                              {active && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {(() => {
                      const activeCustom = draft.variant === "custom";
                      const customValue = draft.customColor ?? DEFAULT_HOME_BANNER_CUSTOM_COLOR;
                      const validCustom = homeBannerCustomColorSchema.safeParse(customValue).success;
                      const swatchColor = validCustom ? customValue : DEFAULT_HOME_BANNER_CUSTOM_COLOR;
                      return (
                        <div
                          className={cn(
                            "rounded-xl border p-3 transition-all",
                            activeCustom
                              ? "border-primary bg-primary/5 ring-1 ring-primary/30 shadow-2xs"
                              : "border-border/70 bg-background hover:border-border",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              disabled={!canChangeDraft}
                              aria-pressed={activeCustom}
                              onClick={() => editBanner({ variant: "custom", customColor: swatchColor })}
                              className="flex flex-1 items-center gap-2.5 text-start cursor-pointer"
                            >
                              <span
                                className="size-4 shrink-0 rounded-full border border-black/15 shadow-2xs"
                                style={{ backgroundColor: swatchColor }}
                              />
                              <div>
                                <span className="block text-xs font-bold text-foreground">لون مخصص</span>
                                <span className="block text-[11px] text-muted-foreground">اختر أي لون من ذوقك أو أدخل الكود</span>
                              </div>
                              {activeCustom && <Check className="ms-auto size-4 shrink-0 text-primary" aria-hidden="true" />}
                            </button>

                            <div className="flex items-center gap-2">
                              <label
                                htmlFor="banner-custom-color-picker"
                                className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border shadow-2xs"
                                style={{ backgroundColor: swatchColor }}
                                title="اختيار لون مخصص"
                              >
                                <input
                                  id="banner-custom-color-picker"
                                  type="color"
                                  aria-label="اختيار لون مخصص"
                                  disabled={!canChangeDraft}
                                  value={swatchColor}
                                  onChange={event => editBanner({ variant: "custom", customColor: event.currentTarget.value })}
                                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                                />
                              </label>
                              <Input
                                id="banner-custom-color"
                                type="text"
                                dir="ltr"
                                maxLength={7}
                                disabled={!canChangeDraft}
                                aria-label="كود اللون المخصص"
                                aria-invalid={activeCustom && !validCustom}
                                value={customValue}
                                onChange={event => editBanner({ variant: "custom", customColor: event.currentTarget.value })}
                                placeholder="#0f766e"
                                className="h-8 w-24 rounded-lg font-mono text-xs text-center uppercase"
                              />
                            </div>
                          </div>
                          {activeCustom && !validCustom && (
                            <p className="mt-2 text-xs text-destructive">أدخل كود لون صالحاً بصيغة #RRGGBB (مثال: #1d4ed8).</p>
                          )}
                        </div>
                      );
                    })()}
                  </CardContent>
                </Card>

                <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                  <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-3">
                    <div className="flex items-start gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <ImageIcon className="size-[18px]" aria-hidden="true" />
                      </span>
                      <div className="space-y-0.5">
                        <CardTitle className="text-base font-bold">صورة الإعلان</CardTitle>
                        <CardDescription className="text-xs">أضف صورة اختيارية واختر كيف تظهر مع النص.</CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4 p-4 sm:p-5">
                    <div className="min-w-0 space-y-2">
                      <div
                        className={cn(
                          "relative grid min-h-40 place-items-center overflow-hidden rounded-2xl border border-dashed p-4 text-center transition-colors focus-within:ring-2 focus-within:ring-primary/50",
                          isDragging ? "border-primary bg-primary/10" : "border-primary/30 bg-muted/30",
                        )}
                        onDragOver={event => {
                          event.preventDefault();
                          if (!canChangeDraft) return;
                          event.dataTransfer.dropEffect = "copy";
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={event => {
                          event.preventDefault();
                          setIsDragging(false);
                          selectImage(event.dataTransfer.files[0]);
                        }}
                      >
                        {imageSrc && image ? (
                          <img
                            key={imageSrc}
                            src={imageSrc}
                            alt=""
                            className="absolute inset-0 size-full object-cover"
                            style={{ objectPosition: image.focus }}
                            onError={event => {
                              event.currentTarget.hidden = true;
                              if (pendingImage) {
                                if (!image.url) editBanner({ image: null });
                                setPendingImage(null);
                                setImageError("تعذّر عرض الصورة. اختر ملف صورة صالحًا وحاول مرة أخرى.");
                              }
                            }}
                          />
                        ) : (
                          <div className="space-y-2">
                            <ImagePlus className="mx-auto size-7 text-primary" aria-hidden="true" />
                            <p className="text-sm font-medium">{canSave ? "اسحب صورة إلى هنا أو اخترها من جهازك" : "لا توجد صورة مضافة"}</p>
                            {canSave && (
                              <p id="banner-image-hint" className="text-xs text-muted-foreground">
                                <bdi dir="ltr">JPG · PNG · WebP</bdi> حتى {HOME_BANNER_IMAGE_MAX_MB.toLocaleString("ar-SA")} ميغابايت
                              </p>
                            )}
                          </div>
                        )}
                        {canSave && (
                          <label
                            htmlFor="banner-image-file"
                            className={cn(
                              "absolute inset-0 cursor-pointer",
                              !canChangeDraft && "cursor-wait",
                              imageSrc && "flex items-end justify-start bg-linear-to-t from-black/60 to-transparent p-3",
                            )}
                          >
                            <span className={cn(
                              "rounded-lg bg-background/95 px-3 py-1.5 text-xs font-semibold text-foreground shadow-sm",
                              !imageSrc && "sr-only",
                            )}>{imageSrc ? "استبدال الصورة" : "اختيار صورة الإعلان"}</span>
                          </label>
                        )}
                        {canSave && (
                          <input
                            id="banner-image-file"
                            type="file"
                            accept={HOME_BANNER_IMAGE_TYPES.join(",")}
                            aria-describedby={!imageSrc ? "banner-image-hint" : undefined}
                            className="sr-only"
                            disabled={!canChangeDraft}
                            onChange={event => {
                              selectImage(event.currentTarget.files?.[0]);
                              event.currentTarget.value = "";
                            }}
                          />
                        )}
                      </div>

                      {image && canSave && (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2">
                          {pendingImage ? (
                            <span className="min-w-0 truncate text-xs text-muted-foreground" dir="auto">{pendingImage.file.name}</span>
                          ) : <span className="text-xs text-muted-foreground">الصورة الحالية</span>}
                          <Button type="button" variant="ghost" size="sm" disabled={!canChangeDraft} onClick={removeImage} className="h-7 gap-1.5 text-destructive hover:text-destructive cursor-pointer">
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            إزالة الصورة
                          </Button>
                        </div>
                      )}
                      {imageError && <p role="alert" className="text-sm text-destructive">{imageError}</p>}
                    </div>

                    {image && (
                      <div className="space-y-2 border-t pt-4" role="group" aria-label="طريقة عرض الصورة">
                        <p className="text-sm font-semibold">طريقة العرض</p>
                        <div className="grid grid-cols-2 gap-2.5">
                          {IMAGE_LAYOUT_OPTIONS.map(({ value, label, description, icon: Icon }) => (
                            <button
                              key={value}
                              type="button"
                              aria-pressed={image.layout === value}
                              disabled={!canChangeDraft}
                              onClick={() => editBanner({ image: { ...image, layout: value } })}
                              className={cn(
                                "space-y-2 rounded-xl border p-3 text-start transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-primary",
                                image.layout === value ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/25" : "bg-background text-muted-foreground hover:border-border",
                              )}
                            >
                              <LayoutThumbnail layout={value} />
                              <div className="flex items-center gap-1.5">
                                <Icon className="size-3.5 text-primary" aria-hidden="true" />
                                <span className="text-xs font-bold text-foreground">{label}</span>
                              </div>
                              <span className="block text-[11px] leading-snug">{description}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Tab 3: Layout Dimensions & Typography */}
              <div
                id="panel-layout"
                role="tabpanel"
                aria-labelledby="tab-layout"
                hidden={activeTab !== "layout"}
                className={cn("space-y-4", activeTab !== "layout" && "hidden")}
              >
                <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                  <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-3">
                    <CardTitle className="text-base font-bold">أبعاد البانر</CardTitle>
                    <CardDescription className="text-xs">العرض يتكيّف مع الشاشة. اترك الارتفاع 0 ليضبطه المحتوى تلقائياً.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5 p-4 sm:p-5">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="preview-banner-minHeightPx" className="gap-1.5">
                          <Monitor className="size-4 text-muted-foreground" />
                          ارتفاع اللابتوب
                        </Label>
                        <div className="flex flex-wrap gap-1">
                          {HEIGHT_PRESETS.map(preset => (
                            <button
                              key={preset.value}
                              type="button"
                              disabled={!canChangeDraft}
                              onClick={() => updateDimension("minHeightPx", preset.value)}
                              className={cn(
                                "rounded-lg border px-2 py-0.5 text-[11px] transition-colors cursor-pointer",
                                dimensions.minHeightPx === preset.value
                                  ? "border-primary bg-primary/10 font-semibold text-primary"
                                  : "border-border/70 text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {renderDimensionInput("minHeightPx")}
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="preview-banner-mobileMinHeightPx" className="gap-1.5">
                          <Smartphone className="size-4 text-muted-foreground" />
                          ارتفاع الجوال
                        </Label>
                        <div className="flex flex-wrap gap-1">
                          {HEIGHT_PRESETS.map(preset => {
                            const currentMobile = dimensions.mobileMinHeightPx ?? dimensions.minHeightPx;
                            return (
                              <button
                                key={preset.value}
                                type="button"
                                disabled={!canChangeDraft}
                                onClick={() => updateDimension("mobileMinHeightPx", preset.value)}
                                className={cn(
                                  "rounded-lg border px-2 py-0.5 text-[11px] transition-colors cursor-pointer",
                                  currentMobile === preset.value
                                    ? "border-primary bg-primary/10 font-semibold text-primary"
                                    : "border-border/70 text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      {renderDimensionInput("mobileMinHeightPx")}
                    </div>

                    <div className="space-y-3 border-t pt-4">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="preview-banner-radiusPx">استدارة الزوايا (بكسل)</Label>
                        <div className="flex flex-wrap gap-1">
                          {RADIUS_PRESETS.map(preset => (
                            <button
                              key={preset.value}
                              type="button"
                              disabled={!canChangeDraft}
                              onClick={() => updateDimension("radiusPx", preset.value)}
                              className={cn(
                                "rounded-lg border px-2 py-0.5 text-[11px] transition-colors cursor-pointer",
                                dimensions.radiusPx === preset.value
                                  ? "border-primary bg-primary/10 font-semibold text-primary"
                                  : "border-border/70 text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="grid grid-cols-[1fr_6.5rem] items-center gap-3">
                        <Slider
                          dir="rtl"
                          min={0}
                          max={48}
                          step={2}
                          disabled={!canChangeDraft}
                          value={[Math.min(48, Math.max(0, dimensions.radiusPx ?? 24))]}
                          onValueChange={([val]) => {
                            if (val !== undefined) updateDimension("radiusPx", val);
                          }}
                          aria-label="شريط استدارة الزوايا"
                        />
                        {renderDimensionInput("radiusPx")}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                  <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-base font-bold">أحجام الخطوط</CardTitle>
                        <CardDescription className="text-xs">تظهر القيم الحالية للخطوط بالبكسل ويمكنك تعديلها أو إعادتها للافتراضي.</CardDescription>
                      </div>
                      {canSave && hasCustomFonts && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={!canChangeDraft}
                          onClick={() => editBanner({ fontSizes: {} })}
                          className="h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <RotateCcw className="size-3" />
                          إعادة ضبط الكل
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="divide-y px-5 py-2">
                    {FONT_CONTROLS.map(({ key, label }) => {
                      const defaultSize = getDefaultFontSize(key, Boolean(imageSrc), image?.layout === "cover");
                      const currentVal = draft.fontSizes?.[key];
                      const isCustom = currentVal !== undefined;
                      const displayVal = currentVal ?? defaultSize;
                      const isInvalid = isCustom && !homeBannerFontSizeSchema.safeParse(currentVal).success;
                      return (
                        <div key={key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                          <div>
                            <Label htmlFor={`banner-font-${key}`} className="text-sm">{label}</Label>
                            <span className="block text-[11px] text-muted-foreground">
                              {isCustom ? `مخصص (الافتراضي ${defaultSize}px)` : `الافتراضي ${defaultSize}px`}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            {canSave && isCustom && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={!canChangeDraft}
                                onClick={() => updateFontSize(key, undefined)}
                                title="العودة للحجم الافتراضي"
                                aria-label={`إعادة ضبط حجم ${label}`}
                                className="size-8 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                <X className="size-3.5" />
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              disabled={!canChangeDraft || displayVal <= 10}
                              onClick={() => updateFontSize(key, displayVal - 1)}
                              aria-label={`تصغير ${label}`}
                              className="size-8 rounded-lg cursor-pointer"
                            >
                              <Minus className="size-3.5" />
                            </Button>
                            <Input
                              id={`banner-font-${key}`}
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              dir="ltr"
                              className="h-8 w-14 rounded-lg text-center tabular-nums"
                              value={Number.isFinite(displayVal) ? String(displayVal) : ""}
                              disabled={!canChangeDraft}
                              aria-invalid={isInvalid}
                              onChange={event => {
                                const parsed = parseDigits(event.currentTarget.value);
                                updateFontSize(key, parsed ?? undefined, false);
                              }}
                              onBlur={() => {
                                if (currentVal !== undefined) updateFontSize(key, currentVal, true);
                              }}
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              disabled={!canChangeDraft || displayVal >= 72}
                              onClick={() => updateFontSize(key, displayVal + 1)}
                              aria-label={`تكبير ${label}`}
                              className="size-8 rounded-lg cursor-pointer"
                            >
                              <Plus className="size-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              </div>
            </section>
          </div>
        )}

      </div>
    </main>
  );
}
