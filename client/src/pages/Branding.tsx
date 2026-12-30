import { useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowRight,
  BookOpen,
  Eye,
  Image as ImageIcon,
  Loader2,
  Palette,
  Save,
  ShieldAlert,
  Type,
  Undo2,
} from "lucide-react";
import { Link } from "wouter";
import {
  BrandColorsPanel,
  BrandGuidelinesPanel,
  BrandLivePreview,
  BrandLogosPanel,
  BrandTypographyPanel,
  useBrandingSettings,
} from "@/features/branding";

export default function Branding() {
  const [activeTab, setActiveTab] = useState("colors");
  const {
    orgSettings,
    colors,
    extended,
    logos,
    isDirty,
    isSaving,
    isResetting,
    uploadingSlot,
    themeSource,
    canAccessBranding,
    canEditColors,
    canUploadLogos,
    canDeleteLogos,
    updateColor,
    updateExtended,
    applyPreset,
    revertChanges,
    handleSave,
    handleResetToOfficial,
    handleLogoUpload,
    handleLogoRemove,
    handleExportJson,
    handleExportCss,
    handleImportJson,
  } = useBrandingSettings();

  if (!canAccessBranding) {
    return (
      <DashboardLayout tabletNavigation>
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6">
          <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center text-red-600 mb-4">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold mb-2">غير مصرح لك بالوصول</h2>
          <p className="text-muted-foreground text-sm max-w-md mb-6">
            تم إلغاء صلاحيات الوصول إلى إعدادات الهوية البصرية من حسابك. يرجى التواصل مع إدارة النظام إذا كنت تعتقد أن هذا خطأ.
          </p>
          <Link href="/settings">
            <Button variant="outline">
              <ArrowRight className="w-4 h-4 ml-2" />
              العودة إلى الإعدادات
            </Button>
          </Link>
        </div>
      </DashboardLayout>
    );
  }

  const sourceLabel =
    themeSource === "database"
      ? "قاعدة البيانات"
      : themeSource === "file"
        ? "ملف الإعدادات"
        : themeSource === "local"
          ? "الذاكرة المحلية"
          : "الافتراضي";

  return (
    <DashboardLayout tabletNavigation>
      <div className="w-full min-w-0 space-y-5 max-w-6xl mx-auto px-3 sm:px-6 pb-8 overflow-x-hidden">
        {/* رأس الصفحة */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/settings">
              <Button variant="ghost" size="icon" type="button" className="min-h-10 min-w-10 shrink-0">
                <ArrowRight className="w-5 h-5" />
              </Button>
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold text-foreground truncate">
                  الهوية البصرية
                </h1>
                {isDirty ? (
                  <Badge variant="secondary" className="text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                    تغييرات غير محفوظة
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-[10px]">
                    المصدر: {sourceLabel}
                  </Badge>
                )}
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                إدارة الألوان، الشعارات، الخطوط، والأنماط الهندسية للبوابة
              </p>
            </div>
          </div>

          {canEditColors && (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              {isDirty && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={revertChanges}
                  disabled={isSaving}
                  className="gap-1.5 min-h-10"
                >
                  <Undo2 className="w-4 h-4" />
                  تراجع
                </Button>
              )}
              <Button
                className="gradient-primary text-white flex-1 sm:flex-initial min-h-10 gap-1.5"
                onClick={() => void handleSave()}
                disabled={isSaving}
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                حفظ التغييرات
              </Button>
            </div>
          )}
        </div>

        {/* التبويبات الرئيسية */}
        <Tabs value={activeTab} onValueChange={setActiveTab} dir="rtl" className="space-y-5">
          <div className="overflow-x-auto pb-1 -mx-3 px-3 sm:mx-0 sm:px-0">
            <TabsList className="inline-flex w-max min-w-full sm:min-w-0 h-auto p-1 gap-1">
              <TabsTrigger value="colors" className="gap-1.5 px-3 py-2 text-xs sm:text-sm">
                <Palette className="w-4 h-4" />
                الألوان والقوالب
              </TabsTrigger>
              <TabsTrigger value="logos" className="gap-1.5 px-3 py-2 text-xs sm:text-sm">
                <ImageIcon className="w-4 h-4" />
                الشعارات والأختام
              </TabsTrigger>
              <TabsTrigger value="typography" className="gap-1.5 px-3 py-2 text-xs sm:text-sm">
                <Type className="w-4 h-4" />
                الخطوط والنمط
              </TabsTrigger>
              <TabsTrigger value="preview" className="gap-1.5 px-3 py-2 text-xs sm:text-sm">
                <Eye className="w-4 h-4" />
                المعاينة الحية
              </TabsTrigger>
              <TabsTrigger value="guidelines" className="gap-1.5 px-3 py-2 text-xs sm:text-sm">
                <BookOpen className="w-4 h-4" />
                القواعد والتصدير
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="colors" className="mt-0">
            <BrandColorsPanel
              colors={colors}
              canEdit={canEditColors}
              onChangeColor={updateColor}
              onApplyPreset={applyPreset}
              onResetOfficial={() => void handleResetToOfficial()}
              isResetting={isResetting}
            />
          </TabsContent>

          <TabsContent value="logos" className="mt-0">
            <BrandLogosPanel
              logos={logos}
              colors={colors}
              canUpload={canUploadLogos}
              canDelete={canDeleteLogos}
              uploadingSlot={uploadingSlot}
              onUpload={handleLogoUpload}
              onRemove={handleLogoRemove}
            />
          </TabsContent>

          <TabsContent value="typography" className="mt-0">
            <BrandTypographyPanel
              colors={colors}
              extended={extended}
              canEdit={canEditColors}
              onChangeExtended={updateExtended}
            />
          </TabsContent>

          <TabsContent value="preview" className="mt-0">
            <BrandLivePreview
              organizationName={orgSettings?.organizationName || "جمعية عمارة المساجد (منارة)"}
              organizationNameShort={orgSettings?.organizationNameShort}
              colors={colors}
              extended={extended}
              logos={logos}
            />
          </TabsContent>

          <TabsContent value="guidelines" className="mt-0">
            <BrandGuidelinesPanel
              colors={colors}
              extended={extended}
              logos={logos}
              canEdit={canEditColors}
              onExportJson={handleExportJson}
              onExportCss={handleExportCss}
              onImportJson={handleImportJson}
            />
          </TabsContent>
        </Tabs>

        {/* معاينة حية سريعة أسفل التبويبات (دون تكرار في تبويب المعاينة) */}
        {activeTab !== "preview" && (
          <BrandLivePreview
            organizationName={orgSettings?.organizationName || "جمعية عمارة المساجد (منارة)"}
            organizationNameShort={orgSettings?.organizationNameShort}
            colors={colors}
            extended={extended}
            logos={logos}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
