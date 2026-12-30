import { useRef } from "react";
import { toast } from "sonner";
import {
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileJson,
  Upload,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { BrandColors, BrandExtendedConfig } from "@shared/brandIdentity";
import type { LogoUrlsState } from "../hooks/useBrandingSettings";
import {
  buildOrnamentalBorderSvg,
  buildStandaloneLatticeSvg,
  buildStandaloneStarSvg,
  downloadTextFile,
  exportBrandCss,
} from "../utils/brandTheme";

interface BrandGuidelinesPanelProps {
  colors: BrandColors;
  extended: BrandExtendedConfig;
  logos: LogoUrlsState;
  canEdit: boolean;
  onExportJson: () => void;
  onExportCss: () => void;
  onImportJson: (file: File) => Promise<void>;
}

export function BrandGuidelinesPanel({
  colors,
  extended,
  logos,
  canEdit,
  onExportJson,
  onExportCss,
  onImportJson,
}: BrandGuidelinesPanelProps) {
  const importRef = useRef<HTMLInputElement>(null);

  const handleCopyCss = async () => {
    try {
      await navigator.clipboard.writeText(exportBrandCss({ colors, extended }));
      toast.success("تم نسخ متغيرات CSS إلى الحافظة");
    } catch {
      toast.error("تعذر النسخ إلى الحافظة");
    }
  };

  return (
    <div className="space-y-5">
      {/* تصدير واستيراد حزمة الهوية */}
      <Card className="border-0 shadow-sm">
        <CardHeader className="p-4 sm:p-5 pb-3">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <FileCode2 className="w-5 h-5 text-primary" />
            تصدير واستيراد حزمة الهوية (Design Tokens)
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            صدّر متغيرات CSS أو ملف JSON لنسخ الهوية البصرية احتياطياً أو مشاركتها بين البيئات
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 pt-0 flex flex-wrap gap-2.5">
          <Button type="button" variant="outline" size="sm" onClick={onExportCss} className="gap-1.5">
            <Download className="w-4 h-4" />
            تصدير ملف CSS
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleCopyCss} className="gap-1.5">
            <Copy className="w-4 h-4" />
            نسخ متغيرات CSS
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onExportJson} className="gap-1.5">
            <FileJson className="w-4 h-4" />
            تصدير JSON
          </Button>
          {canEdit && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => importRef.current?.click()}
                className="gap-1.5"
              >
                <Upload className="w-4 h-4" />
                استيراد JSON
              </Button>
              <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onImportJson(file);
                  e.target.value = "";
                }}
              />
            </>
          )}
        </CardContent>
      </Card>

      {/* المساحة الآمنة وقواعد الاستخدام */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="border-0 shadow-sm">
          <CardHeader className="p-4 sm:p-5 pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpen className="w-5 h-5 text-primary" />
              المساحة الآمنة للشعار
            </CardTitle>
            <CardDescription className="text-xs">
              اترك هامشاً لا يقل عن (X) حول الشعار من جميع الجهات للحفاظ على وضوحه
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 sm:p-5 pt-0">
            <div className="rounded-xl border bg-muted/20 p-6 flex items-center justify-center">
              <div className="relative p-7 border-2 border-dashed border-primary/50 rounded-lg bg-white">
                <span className="absolute top-1.5 right-2 text-[10px] font-mono font-bold text-primary">
                  X
                </span>
                <span className="absolute bottom-1.5 left-2 text-[10px] font-mono font-bold text-primary">
                  X
                </span>
                {logos.logo ? (
                  <img src={logos.logo} alt="معاينة المساحة الآمنة" className="h-16 w-auto object-contain" />
                ) : (
                  <div className="px-4 py-2 rounded-lg text-center" style={{ backgroundColor: colors.colorPrimary1 + "15" }}>
                    <span className="text-lg font-extrabold" style={{ color: colors.colorPrimary1 }}>
                      منارة
                    </span>
                    <span className="block text-[10px] text-muted-foreground">جمعية عمارة المساجد</span>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="p-4 sm:p-5 pb-3">
            <CardTitle className="text-base">إرشادات الاستخدام الصحيح والخاطئ</CardTitle>
            <CardDescription className="text-xs">
              القواعد الأساسية للحفاظ على تناسق الشعار والهوية على الويب والتقارير
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 sm:p-5 pt-0 grid grid-cols-1 gap-2 text-xs">
            {[
              { ok: true, text: "استخدم الشعار الأبيض على خلفيات التركواز والذهبي والصور الداكنة." },
              { ok: true, text: "التزم بنسبة 60% للألوان الأساسية و40% للألوان الثانوية." },
              { ok: false, text: "عدم إضافة ظلال أو تأثيرات بصرية غير معتمدة على الشعار." },
              { ok: false, text: "عدم تغيير أبعاد الشعار أو ضغطه أو تمطيطه." },
              { ok: false, text: "عدم تغيير موقع النص أو إزالة أي جزء من هيكل الشعار." },
              { ok: false, text: "عدم إمالة الشعار أو تدويره أو تحويله إلى خطوط خارجية فقط." },
              { ok: false, text: "عدم تغيير ألوان الشعار أو وضعه على خلفية منخفضة التباين." },
            ].map((rule, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2 rounded-lg border p-2 bg-card"
              >
                {rule.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{rule.text}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* عناصر الهوية الهندسية القابلة للتحميل */}
      <Card className="border-0 shadow-sm">
        <CardHeader className="p-4 sm:p-5 pb-3">
          <CardTitle className="text-base">عناصر الهوية الهندسية (SVG جاهزة للتحميل)</CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            النجوم الثمانية، الشبكة الهندسية، والشريط الزخرفي بألوانك الحالية
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 pt-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                name: "نجمة ثمانية ممتلئة (تركواز)",
                file: "manarah-star-primary.svg",
                svg: buildStandaloneStarSvg(colors.colorPrimary1, "filled"),
              },
              {
                name: "نجمة ثمانية مفرغة (ذهبي)",
                file: "manarah-star-gold.svg",
                svg: buildStandaloneStarSvg(colors.colorPrimary2, "outline"),
              },
              {
                name: "شبكة النجمة الثمانية (باترن)",
                file: "manarah-lattice-pattern.svg",
                svg: buildStandaloneLatticeSvg(colors.colorPrimary1),
              },
              {
                name: "شريط زخرفي جانبي (SVG)",
                file: "manarah-border-ribbon.svg",
                svg: buildOrnamentalBorderSvg(colors.colorPrimary2, "filled"),
              },
            ].map((asset) => (
              <div
                key={asset.file}
                className="rounded-xl border p-3.5 flex flex-col items-center gap-3 bg-card"
              >
                <div className="w-24 h-24 rounded-lg border bg-white p-2 flex items-center justify-center">
                  <img
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset.svg)}`}
                    alt={asset.name}
                    className="w-full h-full object-contain"
                  />
                </div>
                <p className="text-xs font-semibold text-center">{asset.name}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full h-8 text-xs gap-1.5"
                  onClick={() => {
                    downloadTextFile(asset.file, asset.svg, "image/svg+xml");
                    toast.success(`تم تحميل ${asset.file}`);
                  }}
                >
                  <Download className="w-3.5 h-3.5" />
                  تحميل SVG
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
