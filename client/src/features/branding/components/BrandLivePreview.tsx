import { useState } from "react";
import {
  Building2,
  Eye,
  FileText,
  Home,
  LayoutDashboard,
  Monitor,
  Moon,
  Smartphone,
  Star,
  Sun,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  getEnglishFontStack,
  getFontStack,
  getReadableTextColor,
  mixHex,
  resolvePatternColorHex,
  type BrandColors,
  type BrandExtendedConfig,
} from "@shared/brandIdentity";
import type { LogoUrlsState } from "../hooks/useBrandingSettings";
import { buildBrandPatternDataUrl } from "../utils/brandTheme";

interface BrandLivePreviewProps {
  organizationName: string;
  organizationNameShort?: string | null;
  colors: BrandColors;
  extended: BrandExtendedConfig;
  logos: LogoUrlsState;
}

export function BrandLivePreview({
  organizationName,
  organizationNameShort,
  colors,
  extended,
  logos,
}: BrandLivePreviewProps) {
  const [darkPreview, setDarkPreview] = useState(false);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");

  const fontFamily = getFontStack(extended.primaryFont);
  const monoFont = getEnglishFontStack(extended.englishFont);
  const radius = `${extended.borderRadiusRem}rem`;
  const patternHex = resolvePatternColorHex(extended.patternColor, colors);
  const sidebarBg =
    extended.sidebarMode === "navy"
      ? colors.colorSecondary3
      : extended.sidebarMode === "charcoal"
        ? "#1C2430"
        : mixHex(colors.colorPrimary1, "#000000", 0.16);
  const heroBg =
    extended.gradientStyle === "official"
      ? `linear-gradient(135deg, ${colors.colorPrimary1} 0%, ${colors.colorSecondary3} 100%)`
      : extended.gradientStyle === "gold-accent"
        ? `linear-gradient(135deg, ${colors.colorPrimary1} 0%, ${colors.colorPrimary2} 100%)`
        : colors.colorPrimary1;
  const patternUrl = buildBrandPatternDataUrl(
    extended.patternStyle,
    patternHex,
    extended.patternOpacity > 0 ? Math.max(extended.patternOpacity, 0.1) : 0
  );
  const cardPatternWhite = buildBrandPatternDataUrl(
    extended.patternStyle === "none" ? "lattice" : extended.patternStyle,
    "#FFFFFF",
    0.14
  );
  const cardPatternGold = buildBrandPatternDataUrl(
    extended.patternStyle === "none" ? "lattice" : extended.patternStyle,
    colors.colorPrimary2,
    0.18
  );

  const surfaceBg = darkPreview ? "#182230" : "#F8FAFC";
  const cardBg = darkPreview ? "#243245" : "#FFFFFF";
  const textColor = darkPreview ? "#F8FAFC" : "#0F172A";
  const mutedText = darkPreview ? "#CBD5E1" : "#64748B";
  const borderColor = darkPreview ? "rgba(255,255,255,0.14)" : "#E2E8F0";

  return (
    <Card className="border-0 shadow-sm overflow-hidden">
      <CardHeader className="p-4 sm:p-5 pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
              <Eye className="w-5 h-5 text-primary" />
              معاينة توضيحية للهوية البصرية
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              نموذج يوضح كيف تُطبَّق اختياراتك (الألوان، الزخرفة، الخطوط، القائمة الجانبية، وترويسة التقارير) على البوابة الفعلية
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg border p-0.5 bg-muted/40">
              <Button
                type="button"
                size="sm"
                variant={!darkPreview ? "default" : "ghost"}
                className="h-7 px-2.5 text-xs gap-1"
                onClick={() => setDarkPreview(false)}
              >
                <Sun className="w-3.5 h-3.5" />
                فاتح
              </Button>
              <Button
                type="button"
                size="sm"
                variant={darkPreview ? "default" : "ghost"}
                className="h-7 px-2.5 text-xs gap-1"
                onClick={() => setDarkPreview(true)}
              >
                <Moon className="w-3.5 h-3.5" />
                داكن
              </Button>
            </div>
            <div className="inline-flex rounded-lg border p-0.5 bg-muted/40">
              <Button
                type="button"
                size="sm"
                variant={viewport === "desktop" ? "default" : "ghost"}
                className="h-7 px-2.5 text-xs gap-1"
                onClick={() => setViewport("desktop")}
                aria-label="معاينة سطح المكتب"
              >
                <Monitor className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewport === "mobile" ? "default" : "ghost"}
                className="h-7 px-2.5 text-xs gap-1"
                onClick={() => setViewport("mobile")}
                aria-label="معاينة الجوال"
              >
                <Smartphone className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-4 sm:p-5 pt-0 space-y-5">
        <div
          className={`mx-auto transition-all duration-300 border rounded-2xl overflow-hidden shadow-md ${
            viewport === "mobile" ? "max-w-[390px]" : "w-full"
          }`}
          style={{ backgroundColor: surfaceBg, color: textColor, borderColor, fontFamily }}
        >
          {/* الهيدر */}
          <div
            className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 relative"
            style={{
              background: heroBg,
              backgroundImage: patternUrl !== "none" ? `${patternUrl}, ${heroBg}` : heroBg,
            }}
          >
            <div className="flex items-center gap-3 min-w-0">
              {logos.secondaryLogo || logos.logo ? (
                <img
                  src={logos.secondaryLogo || logos.logo || ""}
                  alt="شعار الجمعية"
                  className="h-9 sm:h-11 w-auto object-contain"
                />
              ) : (
                <div
                  className="w-10 h-10 flex items-center justify-center font-bold text-lg shadow-sm"
                  style={{
                    backgroundColor: colors.colorPrimary2,
                    color: getReadableTextColor(colors.colorPrimary2),
                    borderRadius: radius,
                  }}
                >
                  م
                </div>
              )}
              <div className="text-white min-w-0">
                <p className="font-bold text-sm sm:text-base truncate">
                  {organizationName || "جمعية عمارة المساجد (منارة)"}
                </p>
                <p className="text-[11px] opacity-85 truncate">
                  {organizationNameShort || "البوابة الإلكترونية الموحدة"}
                </p>
              </div>
            </div>
            <Badge
              className="border-0 text-[10px] shrink-0"
              style={{
                backgroundColor: colors.colorPrimary2,
                color: getReadableTextColor(colors.colorPrimary2),
              }}
            >
              رسمي
            </Badge>
          </div>

          <div className={`grid ${viewport === "mobile" ? "grid-cols-1" : "grid-cols-[200px_1fr]"}`}>
            {/* القائمة الجانبية */}
            {viewport === "desktop" && (
              <div
                className="p-3 space-y-1.5 text-white text-xs"
                style={{ backgroundColor: sidebarBg }}
              >
                <div
                  className="flex items-center gap-2 px-3 py-2 font-bold shadow-xs"
                  style={{
                    backgroundColor: colors.colorPrimary2,
                    color: getReadableTextColor(colors.colorPrimary2),
                    borderRadius: radius,
                  }}
                >
                  <LayoutDashboard className="w-4 h-4" />
                  <span>لوحة التحكم</span>
                </div>
                {[
                  { icon: Home, label: "المساجد" },
                  { icon: FileText, label: "الطلبات والمشاريع" },
                  { icon: Building2, label: "الموردون والعقود" },
                ].map(({ icon: Icon, label }) => (
                  <div
                    key={label}
                    className="flex items-center gap-2 px-3 py-2 opacity-90 hover:opacity-100"
                    style={{ borderRadius: radius }}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            )}

            {/* المحتوى الرئيسي */}
            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { label: "الطلبات النشطة", value: "128", color: colors.colorPrimary1, icon: FileText },
                  { label: "المشاريع الجارية", value: "42", color: colors.colorPrimary2, icon: Building2 },
                  { label: "رضا المستفيدين", value: "96%", color: colors.colorSecondary2, icon: Star },
                ].map(({ label, value, color, icon: Icon }) => (
                  <div
                    key={label}
                    className="p-3.5 border shadow-xs"
                    style={{ backgroundColor: cardBg, borderColor, borderRadius: radius }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px]" style={{ color: mutedText }}>
                        {label}
                      </span>
                      <span
                        className="w-7 h-7 flex items-center justify-center"
                        style={{ backgroundColor: `${color}22`, borderRadius: radius }}
                      >
                        <Icon className="w-3.5 h-3.5" style={{ color }} />
                      </span>
                    </div>
                    <p className="text-xl font-extrabold" style={{ fontFamily: monoFont }}>
                      {value}
                    </p>
                  </div>
                ))}
              </div>

              {/* أزرار وشارات وعناصر تحكم */}
              <div
                className="p-3.5 border space-y-3"
                style={{ backgroundColor: cardBg, borderColor, borderRadius: radius }}
              >
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="px-3.5 py-1.5 text-xs font-semibold shadow-xs"
                    style={{
                      backgroundColor: colors.colorPrimary1,
                      color: getReadableTextColor(colors.colorPrimary1),
                      borderRadius: radius,
                    }}
                  >
                    زر رئيسي
                  </button>
                  <button
                    type="button"
                    className="px-3.5 py-1.5 text-xs font-semibold shadow-xs"
                    style={{
                      backgroundColor: colors.colorPrimary2,
                      color: getReadableTextColor(colors.colorPrimary2),
                      borderRadius: radius,
                    }}
                  >
                    زر ثانوي ذهبي
                  </button>
                  <button
                    type="button"
                    className="px-3.5 py-1.5 text-xs font-semibold border"
                    style={{
                      borderColor: colors.colorPrimary1,
                      color: darkPreview ? "#FFFFFF" : colors.colorPrimary1,
                      borderRadius: radius,
                    }}
                  >
                    زر مفرّغ
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      defaultChecked
                      style={{ accentColor: colors.colorPrimary1 }}
                    />
                    <span>خيار مفعّل</span>
                  </label>
                  <div className="flex-1 min-w-[120px] flex items-center gap-2">
                    <span className="text-[11px]" style={{ color: mutedText }}>
                      نسبة الإنجاز
                    </span>
                    <div
                      className="flex-1 h-2 rounded-full overflow-hidden"
                      style={{ backgroundColor: borderColor }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{ width: "68%", backgroundColor: colors.colorPrimary1 }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* ترويسة مطبوعة مصغّرة */}
              <div
                className="border p-3 bg-white text-slate-900 space-y-2"
                style={{ borderRadius: radius, borderTop: `4px solid ${colors.colorPrimary1}` }}
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b">
                  <div className="flex items-center gap-2">
                    {logos.logo ? (
                      <img src={logos.logo} alt="شعار التقرير" className="h-8 w-auto object-contain" />
                    ) : (
                      <div
                        className="w-7 h-7 rounded flex items-center justify-center text-white text-xs font-bold"
                        style={{ backgroundColor: colors.colorPrimary1 }}
                      >
                        م
                      </div>
                    )}
                    <div>
                      <p className="text-xs font-bold">نموذج ترويسة التقارير الرسمية</p>
                      <p className="text-[10px] text-slate-500">
                        {organizationName || "جمعية عمارة المساجد (منارة)"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {logos.technical_supervision && (
                      <img src={logos.technical_supervision} alt="إشراف فني" className="h-7 w-auto object-contain" />
                    )}
                    {logos.admin_supervision && (
                      <img src={logos.admin_supervision} alt="إشراف إداري" className="h-7 w-auto object-contain" />
                    )}
                    {logos.stamp && (
                      <img src={logos.stamp} alt="ختم رسمي" className="h-8 w-auto object-contain opacity-90" />
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    colors.colorPrimary1,
                    colors.colorPrimary2,
                    colors.colorSecondary1,
                    colors.colorSecondary2,
                    colors.colorSecondary3,
                    colors.colorSecondary4,
                    colors.colorSecondary5,
                  ].map((c, idx) => (
                    <span
                      key={idx}
                      className="h-2 flex-1 rounded-full"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* معاينة بطاقات الهوية (تركواز / ذهبي / أبيض) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div
            className="rounded-xl p-5 min-h-[120px] flex flex-col items-center justify-center text-center text-white shadow-sm"
            style={{
              backgroundColor: colors.colorPrimary1,
              backgroundImage: cardPatternWhite,
              fontFamily,
            }}
          >
            {logos.secondaryLogo ? (
              <img src={logos.secondaryLogo} alt="شعار أبيض" className="h-10 w-auto object-contain mb-2" />
            ) : (
              <span className="text-xl font-extrabold mb-1">منارة</span>
            )}
            <span className="text-[11px] opacity-90">
              {organizationName || "جمعية عمارة المساجد"}
            </span>
          </div>

          <div
            className="rounded-xl p-5 min-h-[120px] flex flex-col items-center justify-center text-center shadow-sm"
            style={{
              backgroundColor: colors.colorPrimary2,
              backgroundImage: cardPatternWhite,
              color: getReadableTextColor(colors.colorPrimary2),
              fontFamily,
            }}
          >
            {logos.secondaryLogo || logos.logo ? (
              <img src={logos.secondaryLogo || logos.logo || ""} alt="شعار" className="h-10 w-auto object-contain mb-2" />
            ) : (
              <span className="text-xl font-extrabold mb-1">منارة</span>
            )}
            <span className="text-[11px] opacity-90">
              {organizationName || "جمعية عمارة المساجد"}
            </span>
          </div>

          <div
            className="rounded-xl p-5 min-h-[120px] border bg-white text-slate-900 flex flex-col justify-between shadow-sm relative overflow-hidden"
            style={{
              backgroundImage: cardPatternGold,
              backgroundPosition: "left bottom",
              backgroundRepeat: "no-repeat",
              backgroundSize: "120px 120px",
              fontFamily,
            }}
          >
            <div>
              <p className="font-bold text-sm" style={{ color: colors.colorPrimary1 }}>
                {organizationName || "جمعية عمارة المساجد"}
              </p>
              <p className="text-[11px] text-slate-500">
                {organizationNameShort || "المركز الرئيسي"}
              </p>
            </div>
            <p className="text-[10px] text-slate-500 font-mono" dir="ltr" style={{ fontFamily: monoFont }}>
              www.manarah.org.sa
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
