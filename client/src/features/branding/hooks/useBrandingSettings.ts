import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BRAND_V2_COLORS,
  DEFAULT_BRAND_EXTENDED,
  sanitizeBrandIdentity,
  type BrandColors,
  type BrandExtendedConfig,
  type BrandIdentityConfig,
  type BrandPreset,
} from "@shared/brandIdentity";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  applyBrandIdentityToDOM,
  downloadTextFile,
  exportBrandCss,
  exportBrandJson,
  getDefaultBrandIdentity,
  loadLocalBrandIdentity,
  saveLocalBrandIdentity,
  validateLogoFile,
} from "../utils/brandTheme";
import { fetchBrandTheme, resetBrandThemeApi, saveBrandTheme } from "../services/brandingApi";

export type LogoSlotType =
  | "logo"
  | "secondaryLogo"
  | "stamp"
  | "technical_supervision"
  | "admin_supervision";

export interface LogoUrlsState {
  logo: string | null;
  secondaryLogo: string | null;
  stamp: string | null;
  technical_supervision: string | null;
  admin_supervision: string | null;
}

export function useBrandingSettings() {
  const { user } = useAuth();
  const utils = trpc.useUtils();

  const { data: userPermsData } = trpc.permissions.getUserPermissions.useQuery(
    { userId: user?.id ?? 0 },
    { enabled: !!user }
  );

  const effectivePermissions: string[] = Array.isArray(userPermsData)
    ? userPermsData
    : ((user as any)?.permissions ?? []);

  const hasPerm = useCallback(
    (p: string) => effectivePermissions.includes("*") || effectivePermissions.includes(p),
    [effectivePermissions]
  );

  const canView = hasPerm("settings_branding.view");
  const canEditColors =
    hasPerm("settings_branding.edit_colors") || hasPerm("settings_branding.edit");
  const canUploadLogos =
    hasPerm("settings_branding.upload_logos") || hasPerm("settings_branding.edit");
  const canDeleteLogos =
    hasPerm("settings_branding.delete_logos") || hasPerm("settings_branding.edit");
  const canAccessBranding = canView || canEditColors || canUploadLogos || canDeleteLogos;

  const { data: orgSettings, refetch } = trpc.organization.getSettings.useQuery();
  const uploadLogoMutation = trpc.organization.uploadLogo.useMutation();
  const updateSettingsMutation = trpc.organization.updateSettings.useMutation();

  const [colors, setColors] = useState<BrandColors>({ ...BRAND_V2_COLORS });
  const [extended, setExtended] = useState<BrandExtendedConfig>({ ...DEFAULT_BRAND_EXTENDED });
  const [savedSnapshot, setSavedSnapshot] = useState<BrandIdentityConfig>(() =>
    getDefaultBrandIdentity()
  );
  const [logos, setLogos] = useState<LogoUrlsState>({
    logo: null,
    secondaryLogo: null,
    stamp: null,
    technical_supervision: null,
    admin_supervision: null,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<LogoSlotType | null>(null);
  const [themeSource, setThemeSource] = useState<"database" | "file" | "default" | "local">(
    "default"
  );
  const initializedRef = useRef(false);

  // تحميل الإعدادات من API المخصص + إعدادات الجمعية
  useEffect(() => {
    let active = true;
    (async () => {
      const apiData = await fetchBrandTheme();
      if (!active) return;
      if (apiData?.theme) {
        setColors(apiData.theme.colors);
        setExtended(apiData.theme.extended);
        setSavedSnapshot(apiData.theme);
        if (apiData.source) setThemeSource(apiData.source);
        saveLocalBrandIdentity(apiData.theme);
        initializedRef.current = true;
        return;
      }
      const local = loadLocalBrandIdentity();
      if (local && !initializedRef.current) {
        setColors(local.colors);
        setExtended(local.extended);
        setSavedSnapshot(local);
        setThemeSource("local");
        initializedRef.current = true;
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // مزامنة الشعارات والألوان من orgSettings
  useEffect(() => {
    if (!orgSettings) return;
    const s = orgSettings as any;
    setLogos({
      logo: s.logoUrl || null,
      secondaryLogo: s.secondaryLogoUrl || null,
      stamp: s.stampUrl || null,
      technical_supervision: s.technicalSupervisorLogoUrl || null,
      admin_supervision: s.administrativeSupervisorLogoUrl || null,
    });
    if (!initializedRef.current) {
      const merged = sanitizeBrandIdentity({
        colors: {
          colorPrimary1: s.colorPrimary1,
          colorPrimary2: s.colorPrimary2,
          colorSecondary1: s.colorSecondary1,
          colorSecondary2: s.colorSecondary2,
          colorSecondary3: s.colorSecondary3,
          colorSecondary4: s.colorSecondary4,
          colorSecondary5: s.colorSecondary5,
        },
        extended: {
          metaTitle: s.metaTitle || "",
        },
      });
      setColors(merged.colors);
      setExtended((prev) => ({ ...prev, metaTitle: merged.extended.metaTitle || prev.metaTitle }));
      setSavedSnapshot(merged);
      initializedRef.current = true;
    } else if (s.metaTitle) {
      setExtended((prev) => (prev.metaTitle ? prev : { ...prev, metaTitle: s.metaTitle }));
    }
  }, [orgSettings]);

  // معاينة حية فورية على كامل الموقع أثناء التعديل
  useEffect(() => {
    applyBrandIdentityToDOM(colors, extended);
  }, [colors, extended]);

  const isDirty = useMemo(() => {
    return (
      JSON.stringify(colors) !== JSON.stringify(savedSnapshot.colors) ||
      JSON.stringify(extended) !== JSON.stringify(savedSnapshot.extended)
    );
  }, [colors, extended, savedSnapshot]);

  const updateColor = useCallback((key: keyof BrandColors, value: string) => {
    setColors((prev) => ({ ...prev, [key]: value }));
  }, []);

  const updateExtended = useCallback(
    <K extends keyof BrandExtendedConfig>(key: K, value: BrandExtendedConfig[K]) => {
      setExtended((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const applyPreset = useCallback((preset: BrandPreset) => {
    setColors({ ...preset.colors });
    setExtended((prev) => ({ ...prev, ...preset.extended }));
    toast.success(`تم تطبيق قالب "${preset.name}" للمعاينة — اضغط حفظ لتثبيته`);
  }, []);

  const revertChanges = useCallback(() => {
    setColors({ ...savedSnapshot.colors });
    setExtended({ ...savedSnapshot.extended });
    toast.info("تم التراجع عن التغييرات غير المحفوظة");
  }, [savedSnapshot]);

  const handleSave = useCallback(async () => {
    if (!canEditColors) {
      toast.error("ليس لديك صلاحية تعديل وحفظ إعدادات الهوية البصرية");
      return;
    }
    const sanitized = sanitizeBrandIdentity({ colors, extended });
    setIsSaving(true);
    try {
      const apiResult = await saveBrandTheme(sanitized);

      // مزامنة tRPC أيضاً إن كانت متاحة (لضمان تحديث الكاش في كامل التطبيق)
      if (orgSettings) {
        try {
          await updateSettingsMutation.mutateAsync({
            organizationName: orgSettings.organizationName || "جمعية عمارة المساجد",
            ...sanitized.colors,
            metaTitle: sanitized.extended.metaTitle,
          });
        } catch {
          // تمت المحاولة عبر /api/branding/theme بنجاح بالفعل
        }
      }

      setColors(apiResult.theme.colors);
      setExtended(apiResult.theme.extended);
      setSavedSnapshot(apiResult.theme);
      setThemeSource(apiResult.persistedInDatabase ? "database" : "file");
      saveLocalBrandIdentity(apiResult.theme);
      applyBrandIdentityToDOM(apiResult.theme.colors, apiResult.theme.extended);
      if (apiResult.theme.extended.metaTitle.trim()) {
        document.title = `الهوية البصرية - ${apiResult.theme.extended.metaTitle.trim()}`;
      }

      await utils.organization.getSettings.invalidate();
      refetch();
      toast.success(apiResult.message || "تم حفظ الهوية البصرية وتطبيقها بنجاح");
    } catch (error: any) {
      toast.error(error?.message || "فشل في حفظ إعدادات الهوية البصرية");
    } finally {
      setIsSaving(false);
    }
  }, [canEditColors, colors, extended, orgSettings, updateSettingsMutation, utils, refetch]);

  const handleResetToOfficial = useCallback(async () => {
    if (!canEditColors) {
      toast.error("ليس لديك صلاحية استعادة الهوية الرسمية");
      return;
    }
    setIsResetting(true);
    try {
      const result = await resetBrandThemeApi();
      setColors(result.theme.colors);
      setExtended(result.theme.extended);
      setSavedSnapshot(result.theme);
      setThemeSource(result.persistedInDatabase ? "database" : "file");
      saveLocalBrandIdentity(result.theme);
      applyBrandIdentityToDOM(result.theme.colors, result.theme.extended);
      await utils.organization.getSettings.invalidate();
      refetch();
      toast.success("تمت استعادة الهوية البصرية الرسمية");
    } catch (error: any) {
      toast.error(error?.message || "تعذر استعادة الهوية الرسمية");
    } finally {
      setIsResetting(false);
    }
  }, [canEditColors, utils, refetch]);

  const handleLogoUpload = useCallback(
    async (file: File, type: LogoSlotType) => {
      if (!canUploadLogos) {
        toast.error("ليس لديك صلاحية رفع وتحديث الشعارات");
        return;
      }
      const check = validateLogoFile(file);
      if (!check.valid) {
        toast.error(check.error || "ملف غير صالح");
        return;
      }
      setUploadingSlot(type);
      try {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const raw = String(reader.result || "");
            resolve(raw.split(",")[1] || "");
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const result = await uploadLogoMutation.mutateAsync({
          type,
          fileData: base64,
          fileName: file.name,
          mimeType: file.type || "image/png",
        });
        if (result.success && result.url) {
          setLogos((prev) => ({ ...prev, [type]: result.url }));
          toast.success("تم رفع الشعار وتحديثه بنجاح");
          await utils.organization.getSettings.invalidate();
          refetch();
        }
      } catch (error: any) {
        const msg = error?.message || error?.data?.message || "حدث خطأ أثناء رفع الشعار";
        toast.error(`فشل في رفع الشعار: ${msg}`);
      } finally {
        setUploadingSlot(null);
      }
    },
    [canUploadLogos, uploadLogoMutation, utils, refetch]
  );

  const handleLogoRemove = useCallback(
    async (type: LogoSlotType) => {
      if (!canDeleteLogos && !canUploadLogos) {
        toast.error("ليس لديك صلاحية حذف الشعارات");
        return;
      }
      const previous = logos[type];
      setLogos((prev) => ({ ...prev, [type]: null }));
      try {
        const payload: any = {
          organizationName: orgSettings?.organizationName || "جمعية عمارة المساجد",
        };
        if (type === "logo") payload.logoUrl = null;
        if (type === "secondaryLogo") payload.secondaryLogoUrl = null;
        if (type === "stamp") payload.stampUrl = null;
        if (type === "technical_supervision") payload.technicalSupervisorLogoUrl = null;
        if (type === "admin_supervision") payload.administrativeSupervisorLogoUrl = null;

        await updateSettingsMutation.mutateAsync(payload);
        toast.success("تم حذف الشعار بنجاح");
        await utils.organization.getSettings.invalidate();
        refetch();
      } catch {
        setLogos((prev) => ({ ...prev, [type]: previous }));
        toast.error("فشل في حذف الشعار من الخادم");
      }
    },
    [canDeleteLogos, canUploadLogos, logos, orgSettings, updateSettingsMutation, utils, refetch]
  );

  const handleExportJson = useCallback(() => {
    const content = exportBrandJson({ colors, extended });
    downloadTextFile("manarah-brand-identity.json", content, "application/json");
    toast.success("تم تصدير ملف حزمة الهوية (JSON)");
  }, [colors, extended]);

  const handleExportCss = useCallback(() => {
    const content = exportBrandCss({ colors, extended });
    downloadTextFile("manarah-brand-tokens.css", content, "text/css");
    toast.success("تم تصدير متغيرات التصميم (CSS)");
  }, [colors, extended]);

  const handleImportJson = useCallback(
    async (file: File) => {
      if (!canEditColors) {
        toast.error("ليس لديك صلاحية استيراد إعدادات الهوية");
        return;
      }
      if (file.size > 100 * 1024) {
        toast.error("حجم ملف الاستيراد كبير جداً (الحد الأقصى 100KB)");
        return;
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const clean = sanitizeBrandIdentity(parsed);
        setColors(clean.colors);
        setExtended(clean.extended);
        toast.success("تم استيراد حزمة الهوية للمعاينة — اضغط حفظ لتثبيتها");
      } catch {
        toast.error("تعذر قراءة ملف JSON. تأكد من سلامة بنية الملف.");
      }
    },
    [canEditColors]
  );

  return {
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
  };
}
