import { Type, Grid3x3, SlidersHorizontal, Globe } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import {
  BRAND_ENGLISH_FONT_OPTIONS,
  BRAND_FONT_OPTIONS,
  BRAND_GRADIENT_STYLES,
  BRAND_PATTERN_COLORS,
  BRAND_PATTERN_OPTIONS,
  BRAND_SIDEBAR_MODES,
  getEnglishFontStack,
  getFontStack,
  resolvePatternColorHex,
  type BrandColors,
  type BrandExtendedConfig,
} from "@shared/brandIdentity";
import { buildBrandPatternDataUrl } from "../utils/brandTheme";

interface BrandTypographyPanelProps {
  colors: BrandColors;
  extended: BrandExtendedConfig;
  canEdit: boolean;
  onChangeExtended: <K extends keyof BrandExtendedConfig>(
    key: K,
    value: BrandExtendedConfig[K]
  ) => void;
}

export function BrandTypographyPanel({
  colors,
  extended,
  canEdit,
  onChangeExtended,
}: BrandTypographyPanelProps) {
  const previewFontStack = getFontStack(extended.primaryFont);
  const previewMonoStack = getEnglishFontStack(extended.englishFont);
  const patternHex = resolvePatternColorHex(extended.patternColor, colors);

  return (
    <div className="space-y-5">
      {/* عنوان الموقع (Meta Title) */}
      <Card className="border-0 shadow-sm">
        <CardHeader className="p-4 sm:p-5 pb-3">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Globe className="w-5 h-5 text-primary" />
            عنوان التبويب والهوية النصية (SEO / Meta Title)
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            يظهر في شريط تبويب المتصفح وروابط المشاركة عبر واتساب والشبكات الاجتماعية
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 pt-0">
          <div className="space-y-2 max-w-xl">
            <Label htmlFor="brand-meta-title">عنوان البوابة</Label>
            <Input
              id="brand-meta-title"
              value={extended.metaTitle}
              disabled={!canEdit}
              maxLength={120}
              placeholder="مثال: بوابة منارة — جمعية عمارة المساجد"
              onChange={(e) => onChangeExtended("metaTitle", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {extended.metaTitle.length} / 120 حرف
            </p>
          </div>
        </CardContent>
      </Card>

      {/* الخطوط الرسمية */}
      <Card className="border-0 shadow-sm">
        <CardHeader className="p-4 sm:p-5 pb-3">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Type className="w-5 h-5 text-primary" />
            الخطوط الرسمية (Typography)
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            اختر الخط العربي الرئيسي والخط الإنجليزي للأرقام والرموز التقنية
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 pt-0 space-y-5">
          <div className="space-y-2.5">
            <Label className="text-sm font-semibold">الخط العربي الرئيسي</Label>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {BRAND_FONT_OPTIONS.map((font) => {
                const selected = extended.primaryFont === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => onChangeExtended("primaryFont", font.id)}
                    className={`text-right rounded-xl border p-3 transition-all ${
                      selected
                        ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                        : "hover:border-primary/40 hover:bg-accent/40"
                    } ${!canEdit ? "opacity-60 cursor-not-allowed" : ""}`}
                  >
                    <p className="font-bold text-sm" style={{ fontFamily: font.stack }}>
                      {font.label}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                      {font.note}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <Label className="text-sm font-semibold">الخط الإنجليزي والأكواد والأرقام التقنية</Label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {BRAND_ENGLISH_FONT_OPTIONS.map((font) => {
                const selected = extended.englishFont === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => onChangeExtended("englishFont", font.id)}
                    className={`text-right rounded-xl border p-3 transition-all ${
                      selected
                        ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                        : "hover:border-primary/40 hover:bg-accent/40"
                    } ${!canEdit ? "opacity-60 cursor-not-allowed" : ""}`}
                  >
                    <p className="font-bold text-sm" style={{ fontFamily: font.stack }} dir="ltr">
                      {font.label}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-1">{font.note}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* معاينة سلم الأحجام */}
          <div
            className="rounded-xl border bg-muted/20 p-4 space-y-2"
            style={{ fontFamily: previewFontStack }}
          >
            <p className="text-[11px] text-muted-foreground font-semibold">
              معاينة تدرج الأحجام
            </p>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-2xl sm:text-3xl font-extrabold text-foreground">
                عنوان التقرير الرئيسي — جمعية عمارة المساجد
              </p>
              <span className="text-[10px] font-mono text-muted-foreground shrink-0">48pt</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xl sm:text-2xl font-bold text-foreground/95">عنوان القسم الرئيسي</p>
              <span className="text-[10px] font-mono text-muted-foreground shrink-0">44pt</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-base sm:text-lg font-bold text-foreground/85">عنوان جانبي</p>
              <span className="text-[10px] font-mono text-muted-foreground shrink-0">28pt</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm text-muted-foreground leading-relaxed">
                نص تجريبي لاختبار وضوح القراءة والانسجام البصري للخط العربي داخل بطاقات وجداول البوابة.
              </p>
              <span className="text-[10px] font-mono text-muted-foreground shrink-0">18–24pt</span>
            </div>
            <p
              className="text-xs text-primary pt-1"
              style={{ fontFamily: previewMonoStack }}
              dir="ltr"
            >
              HEX {colors.colorPrimary1} · HEX {colors.colorPrimary2} · 1234567890 · REF-2026-0042
            </p>
          </div>
        </CardContent>
      </Card>

      {/* الباترن والأنماط الهندسية + مظهر الواجهة */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="border-0 shadow-sm">
          <CardHeader className="p-4 sm:p-5 pb-3">
            <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
              <Grid3x3 className="w-5 h-5 text-primary" />
              النمط الهندسي (الباترن)
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              اختر شكل الزخرفة الهندسية ولونها وشفافيتها في الهيدر والبنرات
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 sm:p-5 pt-0 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {BRAND_PATTERN_OPTIONS.map((opt) => {
                const selected = extended.patternStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => onChangeExtended("patternStyle", opt.id)}
                    className={`rounded-xl border overflow-hidden text-right transition-all ${
                      selected
                        ? "border-primary ring-2 ring-primary/25"
                        : "hover:border-primary/40"
                    } ${!canEdit ? "opacity-60 cursor-not-allowed" : ""}`}
                  >
                    <div
                      className="h-14 w-full"
                      style={{
                        backgroundColor: colors.colorPrimary1,
                        backgroundImage: buildBrandPatternDataUrl(
                          opt.id,
                          patternHex,
                          opt.id === "none" ? 0 : 0.3
                        ),
                      }}
                    />
                    <div className="p-2.5">
                      <p className="text-xs font-bold">{opt.label}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                        {opt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* لون الزخرفة الهندسية */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold">لون الزخرفة الهندسية</Label>
              <div className="flex flex-wrap gap-2">
                {BRAND_PATTERN_COLORS.map((opt) => {
                  const swatch = resolvePatternColorHex(opt.id, colors);
                  const selected = extended.patternColor === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!canEdit || extended.patternStyle === "none"}
                      onClick={() => onChangeExtended("patternColor", opt.id)}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                        selected
                          ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                          : "hover:border-primary/40"
                      } ${!canEdit || extended.patternStyle === "none" ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                      <span
                        className="w-4 h-4 rounded-full border"
                        style={{ backgroundColor: swatch }}
                      />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs">
                <Label>شفافية الزخرفة الهندسية</Label>
                <span className="font-mono text-muted-foreground">
                  {Math.round(extended.patternOpacity * 100)}%
                </span>
              </div>
              <Slider
                disabled={!canEdit || extended.patternStyle === "none"}
                min={0}
                max={25}
                step={1}
                value={[Math.round(extended.patternOpacity * 100)]}
                onValueChange={([val]) => onChangeExtended("patternOpacity", val / 100)}
              />
            </div>
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="p-4 sm:p-5 pb-3">
            <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
              <SlidersHorizontal className="w-5 h-5 text-primary" />
              أسلوب التدرجات والقائمة الجانبية والحواف
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              تخصيص خفيف للهوية البصرية دون تغيير ترتيب أو هيكل صفحات النظام
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 sm:p-5 pt-0 space-y-4">
            <div className="space-y-2">
              <Label className="text-xs font-semibold">أسلوب التدرج الرئيسي</Label>
              <div className="grid grid-cols-1 gap-2">
                {BRAND_GRADIENT_STYLES.map((opt) => {
                  const selected = extended.gradientStyle === opt.id;
                  const swatchBg =
                    opt.id === "official"
                      ? `linear-gradient(135deg, ${colors.colorPrimary1}, ${colors.colorSecondary3})`
                      : opt.id === "gold-accent"
                        ? `linear-gradient(135deg, ${colors.colorPrimary1}, ${colors.colorPrimary2})`
                        : colors.colorPrimary1;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => onChangeExtended("gradientStyle", opt.id)}
                      className={`flex items-center gap-3 rounded-xl border p-2.5 text-right transition-all ${
                        selected
                          ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                          : "hover:border-primary/40"
                      } ${!canEdit ? "opacity-60 cursor-not-allowed" : ""}`}
                    >
                      <span
                        className="w-12 h-8 rounded-lg border shrink-0"
                        style={{ background: swatchBg }}
                      />
                      <span className="text-xs font-semibold">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold">لون خلفية القائمة الجانبية</Label>
              <div className="grid grid-cols-1 gap-2">
                {BRAND_SIDEBAR_MODES.map((opt) => {
                  const selected = extended.sidebarMode === opt.id;
                  const swatchBg =
                    opt.id === "primary"
                      ? colors.colorPrimary1
                      : opt.id === "navy"
                        ? colors.colorSecondary3
                        : "#1C2430";
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => onChangeExtended("sidebarMode", opt.id)}
                      className={`flex items-center gap-3 rounded-xl border p-2.5 text-right transition-all ${
                        selected
                          ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                          : "hover:border-primary/40"
                      } ${!canEdit ? "opacity-60 cursor-not-allowed" : ""}`}
                    >
                      <span
                        className="w-8 h-8 rounded-lg border shrink-0"
                        style={{ backgroundColor: swatchBg }}
                      />
                      <span className="text-xs font-semibold">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs">
                <Label>استدارة حواف البطاقات والأزرار (Border Radius)</Label>
                <span className="font-mono text-muted-foreground">
                  {extended.borderRadiusRem.toFixed(2)}rem
                </span>
              </div>
              <Slider
                disabled={!canEdit}
                min={25}
                max={125}
                step={5}
                value={[Math.round(extended.borderRadiusRem * 100)]}
                onValueChange={([val]) => onChangeExtended("borderRadiusRem", val / 100)}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
