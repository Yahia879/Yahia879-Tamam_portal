import { useRef, useState } from "react";
import { Loader2, Trash2, Upload, Image as ImageIcon, Eye } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { BrandColors } from "@shared/brandIdentity";
import type { LogoSlotType, LogoUrlsState } from "../hooks/useBrandingSettings";

interface LogoSlotMeta {
  type: LogoSlotType;
  title: string;
  tag: string;
  description: string;
  defaultPreviewBg: "white" | "primary" | "gold" | "dark";
}

const LOGO_SLOTS: LogoSlotMeta[] = [
  {
    type: "logo",
    title: "الشعار الرئيسي الملون",
    tag: "أساسي",
    description: "يُستخدم في الترويسة، صفحات الدخول، والخلفيات الفاتحة والمطبوعات الرسمية.",
    defaultPreviewBg: "white",
  },
  {
    type: "secondaryLogo",
    title: "الشعار الأبيض (للخلفيات الداكنة)",
    tag: "أبيض",
    description: "يُستخدم فوق القائمة الجانبية والهيرو وخلفيات التركواز والذهبي والداكنة.",
    defaultPreviewBg: "primary",
  },
  {
    type: "stamp",
    title: "الختم / الطابع الرسمي",
    tag: "رسمي",
    description: "يُدرج تلقائياً في العقود، سندات القبض، وأوامر الصرف الرسمية (يفضل PNG شفاف).",
    defaultPreviewBg: "white",
  },
  {
    type: "technical_supervision",
    title: "شعار جهة الإشراف الفني",
    tag: "إشراف فني",
    description: "يظهر في ترويسة التقارير الفنية والهندسية ومستندات المشاريع.",
    defaultPreviewBg: "white",
  },
  {
    type: "admin_supervision",
    title: "شعار جهة الإشراف الإداري",
    tag: "إشراف إداري",
    description: "يظهر في التقارير الإدارية والخطابات الرسمية للجمعية.",
    defaultPreviewBg: "white",
  },
];

interface BrandLogosPanelProps {
  logos: LogoUrlsState;
  colors: BrandColors;
  canUpload: boolean;
  canDelete: boolean;
  uploadingSlot: LogoSlotType | null;
  onUpload: (file: File, type: LogoSlotType) => Promise<void>;
  onRemove: (type: LogoSlotType) => Promise<void>;
}

export function BrandLogosPanel({
  logos,
  colors,
  canUpload,
  canDelete,
  uploadingSlot,
  onUpload,
  onRemove,
}: BrandLogosPanelProps) {
  const [dragOverSlot, setDragOverSlot] = useState<LogoSlotType | null>(null);
  const [previewSurface, setPreviewSurface] = useState<Record<LogoSlotType, "white" | "primary" | "gold" | "dark">>({
    logo: "white",
    secondaryLogo: "primary",
    stamp: "white",
    technical_supervision: "white",
    admin_supervision: "white",
  });
  const inputRefs = useRef<Partial<Record<LogoSlotType, HTMLInputElement | null>>>({});

  const getSurfaceStyle = (surface: "white" | "primary" | "gold" | "dark") => {
    if (surface === "primary") return { backgroundColor: colors.colorPrimary1, color: "#FFFFFF" };
    if (surface === "gold") return { backgroundColor: colors.colorPrimary2, color: "#111827" };
    if (surface === "dark") return { backgroundColor: "#18181B", color: "#FFFFFF" };
    return { backgroundColor: "#FFFFFF", color: "#0F172A" };
  };

  return (
    <div className="space-y-5">
      <Card className="border-0 shadow-sm">
        <CardHeader className="p-4 sm:p-5 pb-3">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <ImageIcon className="w-5 h-5 text-primary" />
            إدارة الشعارات والأختام الرسمية
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            اسحب وأفلت ملف الصورة مباشرة أو انقر للرفع — الصيغ المدعومة: PNG, JPG, WEBP (حد أقصى 2MB)
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-5 pt-0">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {LOGO_SLOTS.map((slot) => {
              const url = logos[slot.type];
              const isUploading = uploadingSlot === slot.type;
              const isDragOver = dragOverSlot === slot.type;
              const surface = previewSurface[slot.type] || slot.defaultPreviewBg;

              return (
                <div
                  key={slot.type}
                  className={`rounded-2xl border bg-card p-4 space-y-3 transition-all ${
                    isDragOver ? "border-primary ring-2 ring-primary/30 bg-primary/5" : ""
                  }`}
                  onDragOver={(e) => {
                    if (!canUpload) return;
                    e.preventDefault();
                    setDragOverSlot(slot.type);
                  }}
                  onDragLeave={() => setDragOverSlot(null)}
                  onDrop={(e) => {
                    if (!canUpload) return;
                    e.preventDefault();
                    setDragOverSlot(null);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void onUpload(file, slot.type);
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm">{slot.title}</h4>
                        <Badge variant="secondary" className="text-[10px]">
                          {slot.tag}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                        {slot.description}
                      </p>
                    </div>
                  </div>

                  {/* معاينة الخلفية المتعددة */}
                  <div
                    className="relative rounded-xl border min-h-[140px] flex items-center justify-center p-5 transition-colors overflow-hidden"
                    style={getSurfaceStyle(surface)}
                  >
                    {isUploading ? (
                      <div className="flex flex-col items-center gap-2">
                        <Loader2 className="w-8 h-8 animate-spin" />
                        <span className="text-xs font-semibold">جاري رفع الصورة...</span>
                      </div>
                    ) : url ? (
                      <img
                        src={url}
                        alt={slot.title}
                        className="max-h-24 w-auto object-contain"
                      />
                    ) : (
                      <button
                        type="button"
                        disabled={!canUpload}
                        onClick={() => inputRefs.current[slot.type]?.click()}
                        className={`flex flex-col items-center gap-2 text-center ${
                          canUpload ? "cursor-pointer hover:opacity-80" : "opacity-60 cursor-not-allowed"
                        }`}
                      >
                        <div className="w-12 h-12 rounded-xl border border-current/25 flex items-center justify-center">
                          <Upload className="w-5 h-5" />
                        </div>
                        <span className="text-xs font-semibold">
                          {canUpload ? "اسحب الصورة هنا أو انقر للرفع" : "لا يوجد شعار مرفوع"}
                        </span>
                      </button>
                    )}
                  </div>

                  {/* أزرار اختبار الخلفية + رفع/حذف */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5" role="group" aria-label="اختبار خلفية الشعار">
                      <Eye className="w-3.5 h-3.5 text-muted-foreground ml-0.5" aria-hidden="true" />
                      {(
                        [
                          { id: "white", label: "أبيض", bg: "#FFFFFF" },
                          { id: "gold", label: "ذهبي", bg: colors.colorPrimary2 },
                          { id: "primary", label: "تركواز", bg: colors.colorPrimary1 },
                          { id: "dark", label: "داكن", bg: "#18181B" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setPreviewSurface((prev) => ({ ...prev, [slot.type]: opt.id }))
                          }
                          className={`w-6 h-6 rounded-full border-2 transition-transform ${
                            surface === opt.id
                              ? "border-primary scale-110 ring-2 ring-primary/30"
                              : "border-border hover:scale-105"
                          }`}
                          style={{ backgroundColor: opt.bg }}
                          title={`معاينة على خلفية: ${opt.label}`}
                          aria-label={`معاينة على خلفية ${opt.label}`}
                        />
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {canUpload && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isUploading}
                          onClick={() => inputRefs.current[slot.type]?.click()}
                          className="h-8 gap-1.5 text-xs"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {url ? "استبدال" : "رفع صورة"}
                        </Button>
                      )}
                      {url && (canDelete || canUpload) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isUploading}
                          onClick={() => void onRemove(slot.type)}
                          className="h-8 gap-1 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف
                        </Button>
                      )}
                    </div>
                  </div>

                  <input
                    ref={(el) => {
                      inputRefs.current[slot.type] = el;
                    }}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={!canUpload}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void onUpload(file, slot.type);
                      e.target.value = "";
                    }}
                  />
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
