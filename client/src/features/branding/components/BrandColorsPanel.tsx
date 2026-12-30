import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Palette, RotateCcw, Sparkles, AlertTriangle, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  BRAND_PRESETS,
  BRAND_V2_COLOR_META,
  generateShadeRamp,
  getContrastLevel,
  getContrastRatio,
  hexToCmyk,
  hexToRgb,
  isValidHexColor,
  type BrandColors,
  type BrandPreset,
} from "@shared/brandIdentity";

interface BrandColorsPanelProps {
  colors: BrandColors;
  canEdit: boolean;
  onChangeColor: (key: keyof BrandColors, value: string) => void;
  onApplyPreset: (preset: BrandPreset) => void;
  onResetOfficial: () => void;
  isResetting: boolean;
}

export function BrandColorsPanel({
  colors,
  canEdit,
  onChangeColor,
  onApplyPreset,
  onResetOfficial,
  isResetting,
}: BrandColorsPanelProps) {
  const [copiedValue, setCopiedValue] = useState<string | null>(null);

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedValue(value);
      toast.success(`تم نسخ ${label}: ${value}`);
      setTimeout(() => setCopiedValue((prev) => (prev === value ? null : prev)), 1800);
    } catch {
      toast.error("تعذر النسخ إلى الحافظة");
    }
  };

  const primaryMeta = BRAND_V2_COLOR_META.filter((m) => m.role === "primary");
  const secondaryMeta = BRAND_V2_COLOR_META.filter((m) => m.role === "secondary");

  const primary1WhiteRatio = getContrastRatio(colors.colorPrimary1, "#FFFFFF");
  const primary2DarkRatio = getContrastRatio(colors.colorPrimary2, "#111827");
  const primary2WhiteRatio = getContrastRatio(colors.colorPrimary2, "#FFFFFF");

  const renderContrastBadge = (ratio: number) => {
    const level = getContrastLevel(ratio);
    const isPass = level === "AAA" || level === "AA";
    return (
      <Badge
        variant="outline"
        className={`gap-1 font-mono text-[11px] ${
          isPass
            ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700"
            : level === "AA Large"
              ? "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700"
              : "border-red-300 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300 dark:border-red-700"
        }`}
      >
        {isPass ? (
          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        ) : (
          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
        )}
        {ratio}:1 ({level})
      </Badge>
    );
  };

  const renderColorCard = (item: (typeof BRAND_V2_COLOR_META)[number]) => {
    const value = colors[item.key];
    const valid = isValidHexColor(value);
    const safeHex = valid ? value.toUpperCase() : "#078091";
    const rgb = hexToRgb(safeHex);
    const cmyk = hexToCmyk(safeHex);
    const shades = item.role === "primary" ? generateShadeRamp(safeHex) : [];

    return (
      <div
        key={item.key}
        className="rounded-xl border bg-card p-3.5 sm:p-4 space-y-3 transition-colors hover:border-primary/40"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Label htmlFor={`color-${item.key}`} className="text-sm font-semibold block">
              {item.label}
            </Label>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              {item.description}
            </p>
          </div>
          <Badge variant="secondary" className="shrink-0 font-mono text-[10px]">
            {item.ratio}%
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <input
            id={`color-${item.key}`}
            type="color"
            value={safeHex}
            disabled={!canEdit}
            aria-label={item.label}
            onChange={(e) => onChangeColor(item.key, e.target.value.toUpperCase())}
            className={`w-11 h-10 rounded-lg border p-0.5 bg-transparent shrink-0 ${
              canEdit ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
            }`}
          />
          <Input
            value={value}
            disabled={!canEdit}
            dir="ltr"
            maxLength={7}
            onChange={(e) => onChangeColor(item.key, e.target.value.toUpperCase())}
            className={`flex-1 font-mono text-sm h-10 text-left ${
              !valid ? "border-destructive focus-visible:ring-destructive" : ""
            }`}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-10 shrink-0"
            onClick={() => copyText(safeHex, item.shortLabel)}
            title="نسخ كود HEX"
            aria-label={`نسخ كود ${item.shortLabel}`}
          >
            {copiedValue === safeHex ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </Button>
        </div>

        {!valid && (
          <p className="text-xs text-destructive">أدخل قيمة HEX صحيحة من 6 خانات مثل #078091</p>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground font-mono" dir="ltr">
          <button
            type="button"
            onClick={() => copyText(`rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`, `RGB ${item.shortLabel}`)}
            className="hover:text-foreground transition-colors"
          >
            RGB: {rgb.r}, {rgb.g}, {rgb.b}
          </button>
          <button
            type="button"
            onClick={() =>
              copyText(`cmyk(${cmyk.c}%, ${cmyk.m}%, ${cmyk.y}%, ${cmyk.k}%)`, `CMYK ${item.shortLabel}`)
            }
            className="hover:text-foreground transition-colors"
          >
            CMYK: {cmyk.c}/{cmyk.m}/{cmyk.y}/{cmyk.k}
          </button>
        </div>

        {shades.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] text-muted-foreground">تدرجات اللون</p>
            <div className="grid grid-cols-5 gap-1.5">
              {shades.map((shade, idx) => (
                <button
                  key={`${item.key}-shade-${idx}`}
                  type="button"
                  onClick={() => copyText(shade, `درجة ${idx + 1}`)}
                  className="group flex flex-col items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md p-0.5"
                  title={`نسخ ${shade}`}
                >
                  <span
                    className="w-full h-7 rounded-md border shadow-xs transition-transform group-hover:scale-105"
                    style={{ backgroundColor: shade }}
                  />
                  <span className="text-[9px] font-mono text-muted-foreground hidden sm:inline">
                    {shade}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* القوالب الجاهزة */}
      <Card className="border-0 shadow-sm">
        <CardHeader className="p-4 sm:p-5 pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                <Sparkles className="w-5 h-5 text-primary" />
                قوالب الهوية البصرية الجاهزة
              </CardTitle>
              <CardDescription className="text-xs sm:text-sm mt-1">
                طبّق الألوان الرسمية المعتمدة بنقرة واحدة أو اختر لوحة بديلة
              </CardDescription>
            </div>
            {canEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onResetOfficial}
                disabled={isResetting}
                className="shrink-0 gap-1.5"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? "animate-spin" : ""}`} />
                استعادة الرسمية
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 pt-0">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {BRAND_PRESETS.map((preset) => {
              const isActive =
                preset.colors.colorPrimary1.toUpperCase() === colors.colorPrimary1.toUpperCase() &&
                preset.colors.colorPrimary2.toUpperCase() === colors.colorPrimary2.toUpperCase() &&
                preset.colors.colorSecondary1.toUpperCase() === colors.colorSecondary1.toUpperCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => onApplyPreset(preset)}
                  className={`text-right rounded-xl border p-3.5 transition-all flex flex-col gap-2.5 ${
                    isActive
                      ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                      : "hover:border-primary/50 hover:bg-accent/40"
                  } ${!canEdit ? "opacity-60 cursor-not-allowed" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="font-semibold text-sm">{preset.name}</span>
                    {preset.isOfficial && (
                      <Badge className="text-[10px] px-1.5 py-0">رسمي</Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {preset.description}
                  </p>
                  <div className="flex gap-1.5 h-5 w-full mt-auto">
                    <span
                      className="flex-[3] rounded-sm border"
                      style={{ backgroundColor: preset.colors.colorPrimary1 }}
                    />
                    <span
                      className="flex-[3] rounded-sm border"
                      style={{ backgroundColor: preset.colors.colorPrimary2 }}
                    />
                    <span
                      className="flex-1 rounded-sm border"
                      style={{ backgroundColor: preset.colors.colorSecondary1 }}
                    />
                    <span
                      className="flex-1 rounded-sm border"
                      style={{ backgroundColor: preset.colors.colorSecondary2 }}
                    />
                    <span
                      className="flex-1 rounded-sm border"
                      style={{ backgroundColor: preset.colors.colorSecondary3 }}
                    />
                    <span
                      className="flex-1 rounded-sm border"
                      style={{ backgroundColor: preset.colors.colorSecondary4 }}
                    />
                    <span
                      className="flex-1 rounded-sm border"
                      style={{ backgroundColor: preset.colors.colorSecondary5 }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* نسبة استخدام الألوان + فاحص التباين */}
      <Card className="border-0 shadow-sm">
        <CardHeader className="p-4 sm:p-5 pb-3">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Palette className="w-5 h-5 text-primary" />
            نسبة استخدام الألوان وفحص التباين (WCAG)
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            التوزيع المتوازن: 60% للألوان الأساسية و40% للألوان الثانوية
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 pt-0 space-y-4">
          <div className="w-full h-11 rounded-xl overflow-hidden flex border shadow-xs" role="img" aria-label="شريط نسب استخدام الألوان">
            {BRAND_V2_COLOR_META.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => copyText(colors[item.key], item.shortLabel)}
                style={{
                  width: `${item.ratio}%`,
                  backgroundColor: isValidHexColor(colors[item.key]) ? colors[item.key] : "#078091",
                }}
                className="h-full transition-opacity hover:opacity-85 border-l border-white/25 first:border-l-0"
                title={`${item.shortLabel}: ${colors[item.key]} (${item.ratio}%)`}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <div className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 bg-muted/30">
              <span
                className="w-3.5 h-3.5 rounded-sm border"
                style={{ backgroundColor: colors.colorPrimary1 }}
              />
              <span>نص أبيض على الرئيسي 1:</span>
              {renderContrastBadge(primary1WhiteRatio)}
            </div>
            <div className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 bg-muted/30">
              <span
                className="w-3.5 h-3.5 rounded-sm border"
                style={{ backgroundColor: colors.colorPrimary2 }}
              />
              <span>نص داكن على الرئيسي 2:</span>
              {renderContrastBadge(primary2DarkRatio)}
            </div>
            <div className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 bg-muted/30">
              <span
                className="w-3.5 h-3.5 rounded-sm border"
                style={{ backgroundColor: colors.colorPrimary2 }}
              />
              <span>نص أبيض على الرئيسي 2:</span>
              {renderContrastBadge(primary2WhiteRatio)}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* الألوان الأساسية */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-primary" />
          <h3 className="text-sm sm:text-base font-bold">الألوان الأساسية (2) — 60%</h3>
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {primaryMeta.map(renderColorCard)}
        </div>
      </div>

      {/* الألوان الثانوية */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: colors.colorPrimary2 }} />
          <h3 className="text-sm sm:text-base font-bold">الألوان الثانوية (5) — 40%</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {secondaryMeta.map(renderColorCard)}
        </div>
      </div>
    </div>
  );
}
