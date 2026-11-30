import { useEffect, useState } from "react";
import { Link } from "wouter";
import DashboardLayout from "@/components/DashboardLayout";
import { HomeAnnouncementBanner } from "@/components/HomeAnnouncementBanner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { usePermission } from "@/hooks/usePermission";
import { trpc } from "@/lib/trpc";
import {
  DEFAULT_HOME_BANNER,
  HOME_BANNER_PRESETS,
  HOME_BANNER_VARIANTS,
  isValidHomeBannerUrl,
  resolveHomeBanner,
  type HomeBannerSettings as HomeBannerConfig,
  type HomeBannerVariant,
} from "@shared/homeBanner";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  Eye,
  Loader2,
  Megaphone,
  RotateCcw,
  Save,
  Sparkles,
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

export default function HomeBannerSettings() {
  const canView = usePermission("settings_home_banner.view") || usePermission("settings_home_banner.edit");
  const canEdit = usePermission("settings_home_banner.edit");
  const utils = trpc.useUtils();
  const { data: serverBanner, isLoading } = trpc.organization.getHomeBanner.useQuery(undefined, {
    enabled: canView,
  });

  const [draft, setDraft] = useState<HomeBannerConfig>(DEFAULT_HOME_BANNER);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (serverBanner) {
      setDraft(resolveHomeBanner(serverBanner));
    }
  }, [serverBanner]);

  const updateMutation = trpc.organization.updateHomeBanner.useMutation({
    onSuccess: saved => {
      setDraft(resolveHomeBanner(saved));
      void utils.organization.getHomeBanner.invalidate();
      void utils.organization.getSettings.invalidate();
      toast.success("تم حفظ إعدادات بانر الصفحة الرئيسية بنجاح.");
    },
    onError: error => {
      toast.error(error.message || "حدث خطأ أثناء حفظ إعدادات البانر.");
    },
  });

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

  const handleSave = () => {
    if (!canEdit) return;
    if (!draft.badgeText.trim() || !draft.title.trim() || !draft.description.trim() || !draft.buttonText.trim()) {
      toast.error("يرجى تعبئة الشارة والعنوان والوصف ونص الزر.");
      return;
    }
    if (!isValidHomeBannerUrl(draft.buttonUrl)) {
      toast.error("أدخل رابطاً صالحاً يبدأ بـ / أو https://");
      return;
    }
    updateMutation.mutate({
      ...draft,
      badgeText: draft.badgeText.trim(),
      title: draft.title.trim(),
      description: draft.description.trim(),
      buttonText: draft.buttonText.trim(),
      buttonUrl: draft.buttonUrl.trim(),
      secondaryNote: draft.secondaryNote.trim(),
    });
  };

  if (!canView) {
    return (
      <DashboardLayout tabletNavigation>
        <div dir="rtl" className="mx-auto max-w-2xl p-6">
          <Card className="border-destructive/30 bg-destructive/5">
            <CardContent className="flex items-center gap-3 p-6 text-destructive">
              <AlertCircle className="size-5 shrink-0" />
              <p className="text-sm font-medium">ليس لديك صلاحية الوصول إلى إعدادات بانر الصفحة الرئيسية.</p>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout tabletNavigation>
      <div dir="rtl" className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/settings">
              <Button variant="outline" size="icon" type="button" className="size-10 rounded-xl cursor-pointer" aria-label="العودة للإعدادات">
                <ArrowRight className="size-5" />
              </Button>
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold text-foreground">بانر الصفحة الرئيسية</h1>
                <Badge variant="outline" className="border-primary/30 bg-primary/5 text-primary">
                  <Megaphone className="ml-1 size-3" />
                  إعلان ورابط مباشر
                </Badge>
              </div>
              <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                تخصيص البطاقة البارزة في الصفحة الرئيسية (مثل حملة التأهيل الرمضاني أو الخدمات الطارئة) وربطها بالرابط المباشر
              </p>
            </div>
          </div>

          {canEdit && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDraft(DEFAULT_HOME_BANNER)}
                disabled={updateMutation.isPending}
                className="gap-1.5 rounded-xl cursor-pointer"
              >
                <RotateCcw className="size-4" />
                <span>استعادة الافتراضي</span>
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={updateMutation.isPending}
                className="gap-1.5 rounded-xl font-bold shadow-xs cursor-pointer"
              >
                {updateMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                <span>حفظ التعديلات</span>
              </Button>
            </div>
          )}
        </div>

        {!canEdit && (
          <Alert className="border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20">
            <AlertCircle className="size-4 text-amber-600" />
            <AlertDescription className="text-xs sm:text-sm">
              أنت في وضع العرض فقط؛ يلزم توفر صلاحية «تعديل وتخصيص بانر الصفحة الرئيسية» لحفظ التعديلات.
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
        ) : (
          <>
            {/* Live Preview */}
            <Card className="border-border/60 shadow-xs">
              <CardHeader className="border-b border-border/50 bg-muted/20 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Eye className="size-4 text-primary" />
                    <CardTitle className="text-base font-bold">معاينة مباشرة للبانر</CardTitle>
                  </div>
                  <Badge variant={draft.enabled ? "default" : "secondary"}>
                    {draft.enabled ? "مفعّل ويظهر للزوار" : "مخفي حالياً عن الزوار"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-5">
                {draft.enabled ? (
                  <HomeAnnouncementBanner banner={draft} />
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                      البانر مخفي حالياً؛ فعّل خيار الظهور أدناه ليظهر بهذا الشكل في الصفحة الرئيسية:
                    </p>
                    <div className="opacity-60 pointer-events-none">
                      <HomeAnnouncementBanner banner={{ ...draft, enabled: true }} />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Customization Form */}
            <Card className="border-border/60 shadow-xs">
              <CardHeader className="border-b border-border/50 bg-muted/20 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-base font-bold">إعدادات المحتوى والرابط</CardTitle>
                    <CardDescription className="text-xs">
                      يمكنك تخصيص النصوص واللون والرابط يدوياً أو استخدام أحد القوالب الجاهزة
                    </CardDescription>
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap gap-2">
                      {HOME_BANNER_PRESETS.map(preset => (
                        <Button
                          key={preset.id}
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDraft(preset.data)}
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

              <CardContent className="space-y-5 p-5">
                {/* Visibility Toggles */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="space-y-0.5">
                      <Label className="text-sm font-bold">تفعيل البانر في الصفحة الرئيسية (/)</Label>
                      <p className="text-xs text-muted-foreground">إظهار البطاقة البارزة لجميع زوار الموقع</p>
                    </div>
                    <Switch
                      checked={draft.enabled}
                      disabled={!canEdit}
                      onCheckedChange={checked => setDraft(prev => ({ ...prev, enabled: checked }))}
                      className="cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="space-y-0.5">
                      <Label className="text-sm font-bold">إظهاره في لوحة طالب الخدمة (/requester)</Label>
                      <p className="text-xs text-muted-foreground">عرض نفس البطاقة للمستفيدين بعد تسجيل الدخول</p>
                    </div>
                    <Switch
                      checked={draft.showOnRequesterDashboard}
                      disabled={!canEdit}
                      onCheckedChange={checked => setDraft(prev => ({ ...prev, showOnRequesterDashboard: checked }))}
                      className="cursor-pointer"
                    />
                  </div>
                </div>

                {/* Variant Picker */}
                <div className="space-y-2">
                  <Label className="text-sm font-bold">نمط ولون البانر</Label>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {VARIANT_OPTIONS.filter(opt => HOME_BANNER_VARIANTS.includes(opt.value)).map(opt => {
                      const active = draft.variant === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => setDraft(prev => ({ ...prev, variant: opt.value }))}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                            active
                              ? "border-primary bg-primary/10 text-foreground shadow-2xs"
                              : "border-border/60 bg-background text-muted-foreground hover:border-border"
                          }`}
                        >
                          <span className={`size-3.5 rounded-full shrink-0 ${opt.swatch}`} />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Text Fields */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="banner-badge">نص الشارة العلوية</Label>
                    <Input
                      id="banner-badge"
                      disabled={!canEdit}
                      maxLength={60}
                      value={draft.badgeText}
                      onChange={e => setDraft(prev => ({ ...prev, badgeText: e.target.value }))}
                      placeholder="مثال: التأهيل الرمضاني أو عاجل"
                      className="h-10 rounded-xl"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="banner-button-text">نص الزر</Label>
                    <Input
                      id="banner-button-text"
                      disabled={!canEdit}
                      maxLength={60}
                      value={draft.buttonText}
                      onChange={e => setDraft(prev => ({ ...prev, buttonText: e.target.value }))}
                      placeholder="مثال: التأهيل الرمضاني"
                      className="h-10 rounded-xl"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="banner-title">العنوان الرئيسي</Label>
                  <Input
                    id="banner-title"
                    disabled={!canEdit}
                    maxLength={140}
                    value={draft.title}
                    onChange={e => setDraft(prev => ({ ...prev, title: e.target.value }))}
                    placeholder="مثال: برنامج التأهيل الرمضاني للمساجد — مواسم"
                    className="h-10 rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="banner-description">الوصف</Label>
                  <Textarea
                    id="banner-description"
                    disabled={!canEdit}
                    maxLength={400}
                    rows={3}
                    value={draft.description}
                    onChange={e => setDraft(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="اكتب وصفاً موجزاً وواضحاً للخدمة أو الإعلان الطارئ..."
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="banner-note">ملاحظة إضافية أسفل الوصف (اختياري)</Label>
                  <Input
                    id="banner-note"
                    disabled={!canEdit}
                    maxLength={160}
                    value={draft.secondaryNote}
                    onChange={e => setDraft(prev => ({ ...prev, secondaryNote: e.target.value }))}
                    placeholder="مثال: متاح التقديم المباشر عبر الرابط المخصص"
                    className="h-10 rounded-xl"
                  />
                </div>

                {/* Direct URL + Quick Links + Copy */}
                <div className="space-y-2.5 rounded-2xl border border-border/60 bg-muted/15 p-4">
                  <Label htmlFor="banner-url" className="text-sm font-bold">
                    الرابط المباشر عند الضغط على الزر
                  </Label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      id="banner-url"
                      dir="ltr"
                      disabled={!canEdit}
                      maxLength={500}
                      value={draft.buttonUrl}
                      onChange={e => setDraft(prev => ({ ...prev, buttonUrl: e.target.value }))}
                      placeholder="/requester/mawasim"
                      className="h-10 rounded-xl font-mono text-left"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleCopyDirectLink}
                      className="h-10 gap-1.5 rounded-xl shrink-0 cursor-pointer"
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

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-xs text-muted-foreground">روابط سريعة:</span>
                      {QUICK_LINKS.map(item => (
                        <Button
                          key={item.url}
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setDraft(prev => ({ ...prev, buttonUrl: item.url }))}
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
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
