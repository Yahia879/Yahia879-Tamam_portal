import { useEffect, useState } from "react";
import { Link } from "wouter";
import { HomeBannerPreview } from "@/components/HomeBannerPreview";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAnyPermission, usePermission } from "@/hooks/usePermission";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  DEFAULT_HOME_BANNER,
  DEFAULT_HOME_BANNER_DIMENSIONS,
  HOME_BANNER_IMAGE_MAX_BYTES,
  HOME_BANNER_IMAGE_MAX_MB,
  HOME_BANNER_IMAGE_TYPES,
  HOME_BANNER_PERMISSION_IDS,
  HOME_BANNER_PRESETS,
  HOME_BANNER_VARIANTS,
  homeBannerDimensionsSchema,
  homeBannerFontSizeSchema,
  homeBannerSettingsSchema,
  type HomeBannerImage,
  type HomeBannerFontField,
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
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Megaphone,
  Monitor,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

const VARIANT_OPTIONS: Array<{ value: HomeBannerVariant; label: string; swatch: string }> = [
  { value: "emerald", label: "زمردي (حملات ومواسم)", swatch: "bg-emerald-600" },
  { value: "teal", label: "أزرق مخضر (عام)", swatch: "bg-teal-600" },
  { value: "amber", label: "كهرماني (تنبيه هام)", swatch: "bg-amber-600" },
  { value: "rose", label: "أحمر (عاجل وطارئ)", swatch: "bg-rose-600" },
];

const QUICK_LINKS = [
  { label: "بوابة برنامج مواسم (التأهيل الرمضاني)", url: "/requester/mawasim" },
  { label: "نموذج طلب خدمة جديد", url: "/request-form-dynamic" },
  { label: "صفحة تسجيل المستفيدين", url: "/register" },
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
const FONT_CONTROLS: Array<{ key: HomeBannerFontField; label: string }> = [
  { key: "title", label: "العنوان الرئيسي" },
  { key: "description", label: "الوصف" },
  { key: "badgeText", label: "الشارة العلوية" },
  { key: "buttonText", label: "نص الزر" },
  { key: "secondaryNote", label: "الملاحظة الإضافية" },
];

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

export default function HomeBannerSettings() {
  const canView = useAnyPermission(HOME_BANNER_PERMISSION_IDS);
  const canEdit = usePermission("settings_home_banner.edit");
  const canDelete = usePermission("settings_home_banner.delete");
  const utils = trpc.useUtils();
  const { data: settings, isLoading, refetch } = trpc.organization.getHomeBannerSettings.useQuery(undefined, {
    enabled: canView,
  });

  const [editedBanner, setDraft] = useState<HomeBannerConfig | null>(null);
  const [pendingImage, setPendingImage] = useState<PendingBannerImage | null>(null);
  const [imageError, setImageError] = useState("");
  const [isSaving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [previewSize, setPreviewSize] = useState<"wide" | "mobile">(() =>
    typeof window !== "undefined" && window.matchMedia?.("(max-width: 639px)")?.matches ? "mobile" : "wide",
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const bannerState = settings?.state ?? "default";
  const draft = editedBanner ?? (bannerState === "deleted" ? DEFAULT_HOME_BANNER : settings?.banner ?? DEFAULT_HOME_BANNER);
  const dimensions = draft.dimensions ?? DEFAULT_HOME_BANNER_DIMENSIONS;
  const device = previewSize === "wide" ? PREVIEW_SIZES[0] : PREVIEW_SIZES[1];
  const image = draft.image;
  const imageSrc = pendingImage?.previewUrl ?? image?.url;
  const canSave = Boolean(settings) && canEdit;
  const canDeleteBanner = canDelete && Boolean(settings) && bannerState !== "deleted";

  useEffect(() => () => {
    if (pendingImage) URL.revokeObjectURL(pendingImage.previewUrl);
  }, [pendingImage]);

  function editBanner(changes: Partial<HomeBannerConfig>) {
    setDraft(current => ({ ...(current ?? draft), ...changes }));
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

  const deleteMutation = trpc.organization.deleteHomeBanner.useMutation({
    onSuccess: result => {
      setDeleteOpen(false);
      applySavedBanner(result.banner, result.state);
      toast.success("تم حذف بانر الصفحة الرئيسية.");
    },
    onError: error => toast.error(error.message || "تعذّر حذف البانر."),
  });
  const canChangeDraft = canSave && !isSaving && !deleteMutation.isPending;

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

  function renderDimensionInput(key: "minHeightPx" | "mobileMinHeightPx" | "radiusPx") {
    const value = dimensions[key] ?? (key === "mobileMinHeightPx" ? dimensions.minHeightPx : 0);
    return (
      <Input
        id={`preview-banner-${key}`}
        type="number"
        min={0}
        step={1}
        dir="ltr"
        className="h-9 rounded-xl text-end tabular-nums"
        disabled={!canChangeDraft}
        aria-invalid={!homeBannerDimensionsSchema.shape[key].safeParse(value).success}
        value={Number.isFinite(value) ? value : ""}
        onChange={event => {
          const next = event.currentTarget.value === "" ? 0 : event.currentTarget.valueAsNumber;
          editBanner({
            dimensions: key === "radiusPx"
              ? { ...dimensions, radiusPx: next }
              : {
                  ...dimensions,
                  widthPx: DEFAULT_HOME_BANNER_DIMENSIONS.widthPx,
                  maxHeightPx: 0,
                  mobileMinHeightPx: dimensions.mobileMinHeightPx ?? dimensions.minHeightPx,
                  [key]: next,
                },
          });
        }}
      />
    );
  }

  const handleSave = async () => {
    if (!canChangeDraft || isLoading) return;
    const parsed = homeBannerSettingsSchema.safeParse(draft);
    if (!parsed.success) {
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
      <header className="sticky top-0 z-10 border-b bg-background">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Button asChild variant="outline" size="icon" className="shrink-0 rounded-xl">
              <Link href="/settings" aria-label="العودة للإعدادات">
                <ArrowRight className="size-5" />
              </Link>
            </Button>
            <h1 className="text-base font-bold sm:text-xl">محرر بانر الصفحة الرئيسية</h1>
          </div>

          {(canSave || canDeleteBanner) && (
            <div className="flex flex-wrap items-center gap-2">
              {canDeleteBanner && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSaving || deleteMutation.isPending}
                  onClick={() => setDeleteOpen(true)}
                  className="gap-1.5 rounded-xl text-destructive hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                  حذف البانر
                </Button>
              )}
              {canSave && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setDraft({
                        ...DEFAULT_HOME_BANNER,
                        dimensions: { ...DEFAULT_HOME_BANNER_DIMENSIONS, mobileMinHeightPx: 0 },
                        fontSizes: {},
                      });
                      setPendingImage(null);
                      setImageError("");
                    }}
                    disabled={!canChangeDraft}
                    className="gap-1.5 rounded-xl cursor-pointer"
                  >
                    <RotateCcw className="size-4" />
                    <span>استعادة الافتراضي</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={handleSave}
                    disabled={!canChangeDraft}
                    className="gap-1.5 rounded-xl font-bold shadow-xs cursor-pointer"
                  >
                    {isSaving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                    <span>{isSaving ? "جارٍ الحفظ…" : bannerState === "deleted" ? "حفظ البانر" : "حفظ التعديلات"}</span>
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      <div className="p-3 sm:p-5">
        {!canSave && settings && bannerState !== "deleted" && (
          <Alert className="mb-4 border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20">
            <AlertCircle className="size-4 text-amber-600" />
            <AlertDescription className="text-xs sm:text-sm">
              تعديل محتوى البانر يتطلب صلاحية «تعديل وتخصيص بانر الصفحة الرئيسية».
            </AlertDescription>
          </Alert>
        )}

        {isLoading ? (
          <Card>
            <CardContent className="flex items-center justify-center gap-3 py-12 text-muted-foreground">
              <Loader2 className="size-5 animate-spin text-primary" />
              <span className="text-sm">جارٍ تحميل إعدادات البانر…</span>
            </CardContent>
          </Card>
        ) : !settings ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertDescription>
              تعذّر تحميل إعدادات البانر.
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>إعادة المحاولة</Button>
            </AlertDescription>
          </Alert>
        ) : bannerState === "deleted" && !canSave ? (
          <Card className="border-dashed">
            <CardContent className="flex items-center justify-center gap-3 p-8 text-sm text-muted-foreground">
              <Megaphone className="size-5 shrink-0" />
              لا يوجد بانر في الصفحة الرئيسية حاليًا.
            </CardContent>
          </Card>
        ) : (
          <div className="mx-auto grid max-w-[100rem] items-start gap-4 lg:grid-cols-[minmax(21rem,26rem)_minmax(0,1fr)] lg:gap-6">
            <section aria-labelledby="banner-preview-title" className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <h2 id="banner-preview-title" className="text-sm font-bold">معاينة حية</h2>
                <div className="flex rounded-xl border bg-background p-0.5" role="group" aria-label="حجم المعاينة">
                  {PREVIEW_SIZES.map(({ value, label, icon: Icon }) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={previewSize === value ? "secondary" : "ghost"}
                      aria-pressed={previewSize === value}
                      onClick={() => setPreviewSize(value)}
                      className="gap-1.5 rounded-lg"
                    >
                      <Icon aria-hidden="true" className="size-3.5" />
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="bg-muted/50 p-3 sm:p-5">
                <div className="mx-auto" style={{ maxWidth: `calc(max(220px, 100dvh - 13rem) * ${device.width / device.height})` }}>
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
                    onEditText={canChangeDraft ? key => {
                      const inputId = key === "buttonText" ? "banner-button-text" : `banner-${key}`;
                      document.getElementById(inputId)?.focus();
                    } : undefined}
                  />
                </div>
                <p aria-live="polite" className="mt-2 text-center text-xs text-muted-foreground empty:hidden">
                  {!draft.enabled
                    ? "البانر مخفي في الصفحة الرئيسية."
                    : canChangeDraft
                      ? "اضغط على العنوان أو الوصف أو زر البانر للانتقال إلى حقل تحريره."
                      : null}
                </p>
              </div>
            </section>

            <section aria-label="أدوات تحرير البانر" className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1 [&_input]:scroll-mt-36 [&_textarea]:scroll-mt-36">
              <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <CardTitle className="text-base font-bold">إعدادات المحتوى والرابط</CardTitle>
                      <CardDescription className="text-xs">
                        عدّل النص واللون والرابط، أو ابدأ بقالب جاهز.
                      </CardDescription>
                    </div>
                    {canSave && (
                      <div className="flex flex-wrap gap-2">
                        {HOME_BANNER_PRESETS.map(preset => (
                          <Button
                            key={preset.id}
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canChangeDraft}
                            onClick={() => setDraft({ ...preset.data, image, dimensions, fontSizes: draft.fontSizes })}
                            className="gap-1.5 rounded-xl text-xs cursor-pointer"
                          >
                            <Sparkles className="size-3.5 text-primary" />
                            <span>قالب: {preset.label}</span>
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-5 p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 p-3">
                    <div className="space-y-0.5">
                      <Label htmlFor="banner-enabled" className="text-sm font-bold">تفعيل البانر في الصفحة الرئيسية</Label>
                    </div>
                    <Switch
                      id="banner-enabled"
                      checked={draft.enabled}
                      disabled={!canChangeDraft}
                      onCheckedChange={checked => editBanner({ enabled: checked })}
                      className="cursor-pointer"
                    />
                  </div>

                  <div className="space-y-2" role="group" aria-labelledby="banner-color-label">
                    <p id="banner-color-label" className="text-sm font-semibold">لون البانر</p>
                    <div className="grid grid-cols-2 gap-2.5">
                      {VARIANT_OPTIONS.filter(opt => HOME_BANNER_VARIANTS.includes(opt.value)).map(opt => {
                        const active = draft.variant === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={!canChangeDraft}
                            aria-pressed={active}
                            onClick={() => editBanner({ variant: opt.value })}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                              active
                                ? "border-primary bg-primary/10 text-foreground shadow-2xs"
                                : "border-border/60 bg-background text-muted-foreground hover:border-border"
                            }`}
                          >
                            <span className={`size-3.5 rounded-full shrink-0 ${opt.swatch}`} />
                            <span className="text-start leading-snug">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <h2 className="border-t pt-4 text-sm font-semibold">نص الإعلان</h2>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="banner-title">العنوان الرئيسي</Label>
                      <span className="text-xs tabular-nums text-muted-foreground" dir="ltr">{draft.title.length} / 140</span>
                    </div>
                    <Input
                      id="banner-title"
                      disabled={!canChangeDraft}
                      maxLength={140}
                      value={draft.title}
                      onChange={e => editBanner({ title: e.target.value })}
                      placeholder="مثال: برنامج التأهيل الرمضاني للمساجد — مواسم"
                      className="h-10 rounded-xl"
                    />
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
                      value={draft.description}
                      onChange={e => editBanner({ description: e.target.value })}
                      placeholder="اكتب وصفاً موجزاً وواضحاً للخدمة أو الإعلان الطارئ..."
                      className="rounded-xl"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="banner-badge">نص الشارة العلوية</Label>
                      <Input
                        id="banner-badge"
                        disabled={!canChangeDraft}
                        maxLength={60}
                        value={draft.badgeText}
                        onChange={e => editBanner({ badgeText: e.target.value })}
                        placeholder="مثال: التأهيل الرمضاني أو عاجل"
                        className="h-10 rounded-xl"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="banner-button-text">نص الزر</Label>
                      <Input
                        id="banner-button-text"
                        disabled={!canChangeDraft}
                        maxLength={60}
                        value={draft.buttonText}
                        onChange={e => editBanner({ buttonText: e.target.value })}
                        placeholder="مثال: التأهيل الرمضاني"
                        className="h-10 rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="banner-note">ملاحظة إضافية أسفل الوصف (اختياري)</Label>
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

                  <div className="space-y-2.5 border-t pt-4">
                    <Label htmlFor="banner-url" className="text-sm font-bold">
                      الرابط المباشر عند الضغط على الزر
                    </Label>
                    <div className="flex flex-col items-start gap-2">
                      <Input
                        id="banner-url"
                        dir="ltr"
                        disabled={!canChangeDraft}
                        maxLength={500}
                        value={draft.buttonUrl}
                        onChange={e => editBanner({ buttonUrl: e.target.value })}
                        placeholder="/requester/mawasim"
                        className="h-10 min-w-0 rounded-xl font-mono text-left"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!directShareUrl}
                        onClick={handleCopyDirectLink}
                        size="sm"
                        className="gap-1.5 rounded-lg"
                      >
                        {copiedLink ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
                        <span>{copiedLink ? "تم النسخ" : "نسخ الرابط المباشر"}</span>
                      </Button>
                    </div>

                    {directShareUrl && (
                      <p className="text-xs text-muted-foreground break-all">
                        الرابط الكامل للمشاركة: <span dir="ltr" className="font-mono font-semibold text-foreground">{directShareUrl}</span>
                      </p>
                    )}

                    {canSave && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-xs text-muted-foreground">روابط سريعة:</span>
                        {QUICK_LINKS.map(item => (
                          <Button
                            key={item.url}
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={!canChangeDraft}
                            onClick={() => editBanner({ buttonUrl: item.url })}
                            className="h-7 rounded-lg px-2.5 text-xs text-primary hover:bg-primary/10 cursor-pointer"
                          >
                            {item.label}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-4">
                  <CardTitle className="text-base font-bold">أحجام الخطوط</CardTitle>
                  <CardDescription className="text-xs">اترك الحقل فارغًا لاستخدام الحجم الافتراضي. الأحجام بالبكسل.</CardDescription>
                </CardHeader>
                <CardContent className="divide-y px-5 py-2">
                  {FONT_CONTROLS.map(({ key, label }) => (
                    <div key={key} className="flex items-center justify-between gap-3 py-2">
                      <Label htmlFor={`banner-font-${key}`}>{label}</Label>
                      <Input
                        id={`banner-font-${key}`}
                        type="number"
                        min={10}
                        max={72}
                        dir="ltr"
                        placeholder="—"
                        className="h-9 w-24 rounded-xl text-center tabular-nums"
                        value={draft.fontSizes?.[key] ?? ""}
                        disabled={!canChangeDraft}
                        aria-invalid={draft.fontSizes?.[key] !== undefined && !homeBannerFontSizeSchema.safeParse(draft.fontSizes[key]).success}
                        onChange={event => {
                          const fontSizes = { ...draft.fontSizes };
                          const field = event.currentTarget;
                          if (field.value === "") delete fontSizes[key];
                          else fontSizes[key] = field.valueAsNumber;
                          editBanner({ fontSizes });
                        }}
                      />
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-4">
                  <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <ImageIcon className="size-[18px]" aria-hidden="true" />
                    </span>
                    <div className="space-y-1">
                      <CardTitle className="text-base font-bold">صورة الإعلان</CardTitle>
                      <CardDescription className="text-xs">أضف صورة اختيارية واختر كيف تظهر مع النص.</CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 p-4">
                  <div className="min-w-0 space-y-2">
                    <div
                      className="relative grid min-h-40 place-items-center overflow-hidden rounded-2xl border border-dashed border-primary/30 bg-muted/30 p-4 text-center focus-within:ring-2 focus-within:ring-primary/50"
                      onDragOver={event => {
                        event.preventDefault();
                        if (!canChangeDraft) return;
                        event.dataTransfer.dropEffect = "copy";
                      }}
                      onDrop={event => {
                        event.preventDefault();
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
                            "rounded-lg bg-background px-3 py-1.5 text-xs font-semibold text-foreground",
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
                      <div className="flex items-center justify-between gap-2">
                        {pendingImage ? (
                          <span className="min-w-0 truncate text-xs text-muted-foreground" dir="auto">{pendingImage.file.name}</span>
                        ) : <span className="text-xs text-muted-foreground">الصورة الحالية</span>}
                        <Button type="button" variant="ghost" size="sm" disabled={!canChangeDraft} onClick={removeImage} className="gap-1.5 text-destructive">
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          إزالة الصورة
                        </Button>
                      </div>
                    )}
                    {imageError && <p role="alert" className="text-sm text-destructive">{imageError}</p>}
                  </div>

                  {image && (
                    <div className="space-y-2" role="group" aria-label="طريقة عرض الصورة">
                      <p className="text-sm font-semibold">طريقة العرض</p>
                      <div className="grid grid-cols-2 gap-2">
                        {IMAGE_LAYOUT_OPTIONS.map(({ value, label, description, icon: Icon }) => (
                          <button
                            key={value}
                            type="button"
                            aria-pressed={image.layout === value}
                            disabled={!canChangeDraft}
                            onClick={() => editBanner({ image: { ...image, layout: value } })}
                            className={cn(
                              "space-y-1.5 rounded-xl border p-3 text-start focus-visible:outline-2 focus-visible:outline-primary",
                              image.layout === value ? "border-primary bg-primary/10 text-foreground" : "bg-background text-muted-foreground",
                            )}
                          >
                            <Icon className="size-4 text-primary" aria-hidden="true" />
                            <span className="block text-sm font-semibold">{label}</span>
                            <span className="block text-xs">{description}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-xs">
                <CardHeader className="border-b border-border/50 px-5 pt-4 [.border-b]:pb-4">
                  <CardTitle className="text-base font-bold">أبعاد البانر</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 p-4">
                  <p className="text-xs text-muted-foreground">العرض يتكيّف مع الشاشة. اترك الارتفاع صفرًا ليضبطه المحتوى تلقائيًا.</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="preview-banner-minHeightPx"><Monitor className="size-4" /> ارتفاع اللابتوب</Label>
                      {renderDimensionInput("minHeightPx")}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="preview-banner-mobileMinHeightPx"><Smartphone className="size-4" /> ارتفاع الجوال</Label>
                      {renderDimensionInput("mobileMinHeightPx")}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">قد يزيد الارتفاع عن القيمة المختارة ليظل المحتوى ظاهرًا.</p>
                  <div className="space-y-2 border-t pt-4">
                    <Label htmlFor="preview-banner-radiusPx">استدارة الزوايا (بكسل)</Label>
                    {renderDimensionInput("radiusPx")}
                  </div>
                </CardContent>
              </Card>
            </section>
          </div>
        )}

        <AlertDialog open={deleteOpen && canDeleteBanner} onOpenChange={open => {
          if (!deleteMutation.isPending) setDeleteOpen(open);
        }}>
          <AlertDialogContent dir="rtl" className="rounded-2xl">
            <AlertDialogHeader className="text-right sm:text-right">
              <AlertDialogTitle>حذف بانر الصفحة الرئيسية</AlertDialogTitle>
              <AlertDialogDescription>
                سيزول الإعلان الحالي من صفحات العرض. هل تريد متابعة الحذف؟
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="sm:justify-start">
              <Button
                type="button"
                variant="destructive"
                disabled={!canDeleteBanner || deleteMutation.isPending}
                onClick={() => deleteMutation.mutate()}
              >
                {deleteMutation.isPending ? "جارٍ الحذف…" : "تأكيد الحذف"}
              </Button>
              <AlertDialogCancel disabled={deleteMutation.isPending}>إلغاء</AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </main>
  );
}
