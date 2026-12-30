import path from "path";
import fs from "fs";
import { createHash } from "node:crypto";
import axios from "axios";
import { isOneDriveConfigured, getAccessToken, storagePut } from "../storage";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { getDb } from "../db";
import { organizationSettings, signatories, users, userPermissions, permissions, userRoleAssignments, roles } from "../../drizzle/schema";
import { eq, and, ne, sql, inArray, isNull, or } from "drizzle-orm";
import { calculateUserPermissions } from "../permissions";
import { invalidateSeoCache } from "../seoHelper";
import { BRAND_V2_COLORS, hexColorSchema } from "../../shared/brandIdentity";
import {
  DEFAULT_HOME_BANNER,
  HOME_BANNER_IMAGE_MAX_BYTES,
  HOME_BANNER_IMAGE_TYPES,
  canViewHomeBannerSettings,
  homeBannerSettingsSchema,
  readHomeBannerSettings,
  resolveHomeBanner,
} from "../../shared/homeBanner";

const bannerImageFormats = {
  "image/jpeg": { extension: "jpg", matches: (bytes: Buffer) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  "image/png": {
    extension: "png",
    matches: (bytes: Buffer) =>
      bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      && bytes.toString("ascii", 12, 16) === "IHDR",
  },
  "image/webp": {
    extension: "webp",
    matches: (bytes: Buffer) => bytes.toString("ascii", 0, 4) === "RIFF"
      && ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16))
      && bytes.toString("ascii", 8, 12) === "WEBP",
  },
};
const homeBannerColumns = { id: organizationSettings.id, homeBanner: organizationSettings.homeBanner };

async function ensureSignatoriesUserIdColumn(db: any) {
  try {
    await db.execute(sql`ALTER TABLE signatories ADD COLUMN userId INT NULL;`);
  } catch (e) {
    // Ignore error if column already exists
  }
}

export const organizationRouter = router({
  // جلب إعدادات الجمعية
  getSettings: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

    const settings = await db.select().from(organizationSettings).orderBy(organizationSettings.id).limit(1);
    
    if (settings.length === 0) {
      // إرجاع قيم افتراضية إذا لم توجد إعدادات
      return {
        id: null,
        organizationName: "",
        organizationNameShort: "",
        officialReportsName: "",
        licenseNumber: "",
        administrativeSupervisor: "",
        technicalSupervisor: "",
        boardChairmanName: "",
        executiveDirectorName: "",
        accountantName: "",
        pmoManagerName: "",
        csrManagerName: "",
        aboutOrganization: "",
        address: "",
        city: "",
        phone: "",
        email: "",
        website: "",
        logoUrl: "",
        stampUrl: "",
        secondaryLogoUrl: "",
        bankName: "",
        bankAccountName: "",
        iban: "",
        contractPrefix: "CON",
        contractFooterText: "",
        contractTermsAndConditions: "",
        colorPrimary1: BRAND_V2_COLORS.colorPrimary1,
        colorPrimary2: BRAND_V2_COLORS.colorPrimary2,
        colorSecondary1: BRAND_V2_COLORS.colorSecondary1,
        colorSecondary2: BRAND_V2_COLORS.colorSecondary2,
        colorSecondary3: BRAND_V2_COLORS.colorSecondary3,
        colorSecondary4: BRAND_V2_COLORS.colorSecondary4,
        colorSecondary5: BRAND_V2_COLORS.colorSecondary5,
        metaTitle: "",
        authorizedSignatory: "",
        signatoryTitle: "",
        signatoryPhone: "",
        signatoryEmail: "",
        homeBanner: DEFAULT_HOME_BANNER,
      };
    }
    
    return {
      ...settings[0],
      homeBanner: resolveHomeBanner(settings[0].homeBanner),
    };
  }),

  getHomeBanner: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) return DEFAULT_HOME_BANNER;
    const settings = await db.select(homeBannerColumns).from(organizationSettings).orderBy(organizationSettings.id).limit(1);
    return resolveHomeBanner(settings[0]?.homeBanner);
  }),

  getHomeBannerSettings: protectedProcedure.query(async ({ ctx }) => {
    const userPermissions = await calculateUserPermissions(ctx.user.id);
    if (!canViewHomeBannerSettings(userPermissions)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية عرض إعدادات بانر الصفحة الرئيسية" });
    }
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });
    const [existing] = await db.select(homeBannerColumns).from(organizationSettings).orderBy(organizationSettings.id).limit(1);
    return readHomeBannerSettings(existing?.homeBanner);
  }),

  updateHomeBanner: protectedProcedure
    .input(homeBannerSettingsSchema.extend({
      imageUpload: z.object({
        mimeType: z.enum(HOME_BANNER_IMAGE_TYPES),
        base64: z.base64().min(1).max(Math.ceil(HOME_BANNER_IMAGE_MAX_BYTES / 3) * 4),
      }).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const userPermissions = await calculateUserPermissions(ctx.user.id);
      if (!userPermissions.includes("settings_home_banner.edit")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعديل بانر الصفحة الرئيسية" });
      }

      const { imageUpload, ...settings } = input;
      let uploadedUrl: string | undefined;
      if (imageUpload) {
        const [existing] = await db.select(homeBannerColumns).from(organizationSettings).orderBy(organizationSettings.id).limit(1);
        if (!(settings.image === undefined ? resolveHomeBanner(existing?.homeBanner).image : settings.image)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "حدّد طريقة عرض صورة البانر." });
        }
        const bytes = Buffer.from(imageUpload.base64, "base64");
        const format = bannerImageFormats[imageUpload.mimeType];
        if (bytes.length > HOME_BANNER_IMAGE_MAX_BYTES || !format.matches(bytes)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "اختر صورة سليمة بصيغة JPG أو PNG أو WebP." });
        }
        const hash = createHash("sha256").update(bytes).digest("hex");
        try {
          const { url } = await storagePut(`organization/home-banner-${hash}.${format.extension}`, bytes, imageUpload.mimeType);
          uploadedUrl = url;
        } catch (error) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر حفظ صورة البانر. حاول مرة أخرى.", cause: error });
        }
      }

      const saved = await db.transaction(async tx => {
        const [existing] = await tx.select(homeBannerColumns).from(organizationSettings)
          .orderBy(organizationSettings.id).limit(1).for("update");
        const currentBanner = resolveHomeBanner(existing?.homeBanner);
        let image = settings.image === undefined ? currentBanner.image : settings.image;
        if (uploadedUrl) {
          if (!image) throw new TRPCError({ code: "CONFLICT", message: "تغيّرت إعدادات الصورة. أعد فتح الصفحة وحاول مرة أخرى." });
          image = { ...image, url: uploadedUrl };
        }
        const banner = resolveHomeBanner({
          ...settings,
          image,
          customColor: settings.customColor ?? currentBanner.customColor,
          dimensions: { ...currentBanner.dimensions, ...settings.dimensions },
          fontSizes: settings.fontSizes ?? currentBanner.fontSizes,
        });
        if (existing) {
          await tx.update(organizationSettings).set({ homeBanner: banner, updatedBy: ctx.user.id })
            .where(eq(organizationSettings.id, existing.id));
        } else {
          await tx.insert(organizationSettings).values({ organizationName: "بوابة منارة", homeBanner: banner, updatedBy: ctx.user.id });
        }
        return banner;
      });
      invalidateSeoCache();
      return saved;
    }),

  deleteHomeBanner: protectedProcedure.mutation(async ({ ctx }) => {
    const userPermissions = await calculateUserPermissions(ctx.user.id);
    if (!userPermissions.includes("settings_home_banner.delete")) {
      throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية حذف بانر الصفحة الرئيسية" });
    }
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });
    const homeBanner = { deleted: true } as const;
    await db.transaction(async tx => {
      const [existing] = await tx.select(homeBannerColumns).from(organizationSettings)
        .orderBy(organizationSettings.id).limit(1).for("update");
      if (readHomeBannerSettings(existing?.homeBanner).state === "deleted") return;
      if (existing) {
        await tx.update(organizationSettings).set({ homeBanner, updatedBy: ctx.user.id })
          .where(eq(organizationSettings.id, existing.id));
      } else {
        await tx.insert(organizationSettings).values({ organizationName: "بوابة منارة", homeBanner, updatedBy: ctx.user.id });
      }
    });
    invalidateSeoCache();
    return readHomeBannerSettings(homeBanner);
  }),

  // جلب شعار الجمعية بصيغة Base64 لتصدير ملفات الـ PDF بشكل نظيف ودون مشاكل Tainted Canvas
  getLogoBase64: publicProcedure.query(async () => {
    const db = await getDb();
    let logoUrl = "";
    let orgName = "جمعية منارة للعناية بالمساجد";

    if (db) {
      try {
        const settings = await db.select().from(organizationSettings).limit(1);
        if (settings.length > 0) {
          logoUrl = settings[0].logoUrl || "";
          orgName = settings[0].officialReportsName || settings[0].organizationName || orgName;
        }
      } catch (err) {
        console.warn("[getLogoBase64] Failed to fetch settings:", err);
      }
    }

    // محاولة جلب الصورة وتحويلها إلى Base64
    let base64 = "";
    if (logoUrl) {
      try {
        const fileKey = logoUrl.replace(/^\/uploads\//, "");
        const localPath = path.join(process.cwd(), "uploads", fileKey);

        // 1. إذا كان الملف موجوداً محلياً
        if (fs.existsSync(localPath)) {
          const fileBuf = await fs.promises.readFile(localPath);
          const ext = path.extname(localPath).replace(".", "").toLowerCase() || "png";
          base64 = `data:image/${ext === "svg" ? "svg+xml" : ext};base64,${fileBuf.toString("base64")}`;
        } else if (isOneDriveConfigured()) {
          // 2. إذا كان على OneDrive
          const token = await getAccessToken();
          const upn = process.env.ONEDRIVE_USER_PRINCIPAL_NAME;
          const metadataUrl = `https://graph.microsoft.com/v1.0/users/${upn}/drive/root:/${fileKey}`;
          const metaRes = await axios.get(metadataUrl, {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 10000,
          });
          const downloadUrl = metaRes.data?.["@microsoft.graph.downloadUrl"];
          if (downloadUrl) {
            const fileRes = await axios.get(downloadUrl, {
              responseType: "arraybuffer",
              timeout: 15000,
            });
            const fileBuf = Buffer.from(fileRes.data);

            // حفظه محلياً في الكاش لتسريع الطلبات القادمة
            try {
              const dir = path.dirname(localPath);
              if (!fs.existsSync(dir)) await fs.promises.mkdir(dir, { recursive: true });
              await fs.promises.writeFile(localPath, fileBuf);
            } catch (writeErr) {
              console.warn("[getLogoBase64] Failed to cache file locally:", writeErr);
            }

            const ext = path.extname(fileKey).replace(".", "").toLowerCase() || "png";
            base64 = `data:image/${ext === "svg" ? "svg+xml" : ext};base64,${fileBuf.toString("base64")}`;
          }
        } else if (logoUrl.startsWith("http://") || logoUrl.startsWith("https://")) {
          // 3. رابط خارجي
          const fileRes = await axios.get(logoUrl, {
            responseType: "arraybuffer",
            timeout: 15000,
          });
          const contentType = fileRes.headers["content-type"] || "image/png";
          base64 = `data:${contentType};base64,${Buffer.from(fileRes.data).toString("base64")}`;
        }
      } catch (err: any) {
        console.warn("[getLogoBase64] Error fetching remote logo:", err?.message);
      }
    }

    // 4. الاحتياطي الأخير: قراءة شعار النظام الافتراضي من مجلد public
    if (!base64) {
      try {
        const publicLogoPath = path.join(process.cwd(), "client", "public", "logo.png");
        if (fs.existsSync(publicLogoPath)) {
          const buf = await fs.promises.readFile(publicLogoPath);
          base64 = `data:image/png;base64,${buf.toString("base64")}`;
        }
      } catch (err) {
        console.warn("[getLogoBase64] Failed to load fallback logo.png:", err);
      }
    }

    return {
      logoBase64: base64,
      organizationName: orgName,
    };
  }),

  // تحديث إعدادات الجمعية
  updateSettings: protectedProcedure
    .input(z.object({
      // بيانات الجمعية الأساسية
      organizationName: z.string().min(1, "اسم الجمعية مطلوب"),
      organizationNameShort: z.string().optional(),
      officialReportsName: z.string().optional(),
      licenseNumber: z.string().optional(),
      administrativeSupervisor: z.string().optional(),
      technicalSupervisor: z.string().optional(),
      boardChairmanName: z.string().optional(),
      executiveDirectorName: z.string().optional(),
      accountantName: z.string().optional(),
      pmoManagerName: z.string().optional(),
      csrManagerName: z.string().optional(),
      aboutOrganization: z.string().optional(),
      // بيانات التواصل
      address: z.string().optional(),
      city: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().email("البريد الإلكتروني غير صحيح").optional().or(z.literal("")),
      website: z.string().optional(),
      // الشعارات والأختام
      logoUrl: z.string().nullable().optional(),
      stampUrl: z.string().nullable().optional(),
      secondaryLogoUrl: z.string().nullable().optional(),
      technicalSupervisorLogoUrl: z.string().nullable().optional(),
      administrativeSupervisorLogoUrl: z.string().nullable().optional(),
      // البيانات البنكية
      bankName: z.string().optional(),
      bankAccountName: z.string().optional(),
      iban: z.string().optional(),
      // إعدادات العقود
      contractPrefix: z.string().optional(),
      contractFooterText: z.string().optional(),
      contractTermsAndConditions: z.string().optional(),
      // الألوان (تحقق أمني صارم من صيغة HEX)
      colorPrimary1: hexColorSchema.optional(),
      colorPrimary2: hexColorSchema.optional(),
      colorSecondary1: hexColorSchema.optional(),
      colorSecondary2: hexColorSchema.optional(),
      colorSecondary3: hexColorSchema.optional(),
      colorSecondary4: hexColorSchema.optional(),
      colorSecondary5: hexColorSchema.optional(),
      metaTitle: z.string().optional(),
      // بيانات المفوض بالتوقيع
      authorizedSignatory: z.string().optional(),
      signatoryTitle: z.string().optional(),
      signatoryPhone: z.string().optional(),
      signatoryEmail: z.string().email("البريد الإلكتروني غير صحيح").optional().or(z.literal("")),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من صلاحية المستخدم بحسب الصلاحيات الدقيقة الفعلية
      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      const canEditBasic = userPermissions.includes("settings_org.edit_basic") || userPermissions.includes("*");
      const canEditSupervision = userPermissions.includes("settings_org.edit_supervision") || userPermissions.includes("*");
      const canEditOfficials = userPermissions.includes("settings_org.edit_officials") || userPermissions.includes("*");
      const canEditBanks = userPermissions.includes("settings_org.edit_banks") || userPermissions.includes("*");
      const canEditContracts = userPermissions.includes("settings_org.edit_contracts") || userPermissions.includes("*");
      const canEditBrandingColors = userPermissions.includes("settings_branding.edit_colors") || userPermissions.includes("settings_branding.edit") || userPermissions.includes("*");
      const canEditBrandingLogos = userPermissions.includes("settings_branding.upload_logos") || userPermissions.includes("settings_branding.delete_logos") || userPermissions.includes("settings_branding.edit") || userPermissions.includes("*");

      const hasAnyEditPerm = canEditBasic || canEditSupervision || canEditOfficials || canEditBanks || canEditContracts || canEditBrandingColors || canEditBrandingLogos;
      if (!hasAnyEditPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعديل إعدادات الجمعية" });
      }

      // التحقق من وجود إعدادات سابقة
      const existingSettings = await db.select().from(organizationSettings).limit(1);
      const existing = existingSettings[0];

      // بناء كائن التحديث بدقة بحسب الصلاحيات الممنوحة فقط
      const settingsData: any = {
        updatedBy: ctx.user.id,
      };

      if (canEditBasic) {
        settingsData.organizationName = input.organizationName !== undefined ? input.organizationName : (existing?.organizationName || "جمعية تمام للعناية بالمساجد");
        settingsData.organizationNameShort = input.organizationNameShort !== undefined ? (input.organizationNameShort || null) : (existing?.organizationNameShort || null);
        settingsData.officialReportsName = input.officialReportsName !== undefined ? (input.officialReportsName || null) : (existing?.officialReportsName || null);
        settingsData.licenseNumber = input.licenseNumber !== undefined ? (input.licenseNumber || null) : (existing?.licenseNumber || null);
        settingsData.aboutOrganization = input.aboutOrganization !== undefined ? (input.aboutOrganization || null) : (existing?.aboutOrganization || null);
        settingsData.address = input.address !== undefined ? (input.address || null) : (existing?.address || null);
        settingsData.city = input.city !== undefined ? (input.city || null) : (existing?.city || null);
        settingsData.phone = input.phone !== undefined ? (input.phone || null) : (existing?.phone || null);
        settingsData.email = input.email !== undefined ? (input.email || null) : (existing?.email || null);
        settingsData.website = input.website !== undefined ? (input.website || null) : (existing?.website || null);
        settingsData.metaTitle = input.metaTitle !== undefined ? (input.metaTitle || null) : (existing?.metaTitle || null);
      }

      if (canEditSupervision) {
        settingsData.administrativeSupervisor = input.administrativeSupervisor !== undefined ? (input.administrativeSupervisor || null) : (existing?.administrativeSupervisor || null);
        settingsData.technicalSupervisor = input.technicalSupervisor !== undefined ? (input.technicalSupervisor || null) : (existing?.technicalSupervisor || null);
      }

      if (canEditOfficials) {
        settingsData.boardChairmanName = input.boardChairmanName !== undefined ? (input.boardChairmanName || null) : (existing?.boardChairmanName || null);
        settingsData.executiveDirectorName = input.executiveDirectorName !== undefined ? (input.executiveDirectorName || null) : (existing?.executiveDirectorName || null);
        settingsData.accountantName = input.accountantName !== undefined ? (input.accountantName || null) : (existing?.accountantName || null);
        settingsData.pmoManagerName = input.pmoManagerName !== undefined ? (input.pmoManagerName || null) : (existing?.pmoManagerName || null);
        settingsData.csrManagerName = input.csrManagerName !== undefined ? (input.csrManagerName || null) : (existing?.csrManagerName || null);
        settingsData.authorizedSignatory = input.authorizedSignatory !== undefined ? (input.authorizedSignatory || null) : (existing?.authorizedSignatory || null);
        settingsData.signatoryTitle = input.signatoryTitle !== undefined ? (input.signatoryTitle || null) : (existing?.signatoryTitle || null);
        settingsData.signatoryPhone = input.signatoryPhone !== undefined ? (input.signatoryPhone || null) : (existing?.signatoryPhone || null);
        settingsData.signatoryEmail = input.signatoryEmail !== undefined ? (input.signatoryEmail || null) : (existing?.signatoryEmail || null);
      }

      if (canEditBanks) {
        settingsData.bankName = input.bankName !== undefined ? (input.bankName || null) : (existing?.bankName || null);
        settingsData.bankAccountName = input.bankAccountName !== undefined ? (input.bankAccountName || null) : (existing?.bankAccountName || null);
        settingsData.iban = input.iban !== undefined ? (input.iban || null) : (existing?.iban || null);
      }

      if (canEditContracts) {
        settingsData.contractPrefix = input.contractPrefix !== undefined ? (input.contractPrefix || "CON") : (existing?.contractPrefix || "CON");
        settingsData.contractFooterText = input.contractFooterText !== undefined ? (input.contractFooterText || null) : (existing?.contractFooterText || null);
        settingsData.contractTermsAndConditions = input.contractTermsAndConditions !== undefined ? (input.contractTermsAndConditions || null) : (existing?.contractTermsAndConditions || null);
      }

      if (canEditBrandingColors) {
        settingsData.colorPrimary1 = input.colorPrimary1 || existing?.colorPrimary1 || BRAND_V2_COLORS.colorPrimary1;
        settingsData.colorPrimary2 = input.colorPrimary2 || existing?.colorPrimary2 || BRAND_V2_COLORS.colorPrimary2;
        settingsData.colorSecondary1 = input.colorSecondary1 || existing?.colorSecondary1 || BRAND_V2_COLORS.colorSecondary1;
        settingsData.colorSecondary2 = input.colorSecondary2 || existing?.colorSecondary2 || BRAND_V2_COLORS.colorSecondary2;
        settingsData.colorSecondary3 = input.colorSecondary3 || existing?.colorSecondary3 || BRAND_V2_COLORS.colorSecondary3;
        settingsData.colorSecondary4 = input.colorSecondary4 || existing?.colorSecondary4 || BRAND_V2_COLORS.colorSecondary4;
        settingsData.colorSecondary5 = input.colorSecondary5 || existing?.colorSecondary5 || BRAND_V2_COLORS.colorSecondary5;
        if (input.metaTitle !== undefined) {
          settingsData.metaTitle = input.metaTitle || null;
        }
      }

      if (canEditBrandingLogos) {
        if (input.logoUrl !== undefined) {
          settingsData.logoUrl = input.logoUrl || null;
        }
        if (input.stampUrl !== undefined) {
          settingsData.stampUrl = input.stampUrl || null;
        }
        if (input.secondaryLogoUrl !== undefined) {
          settingsData.secondaryLogoUrl = input.secondaryLogoUrl || null;
        }
      }

      if (canEditSupervision || canEditBrandingLogos) {
        if (input.technicalSupervisorLogoUrl !== undefined) {
          settingsData.technicalSupervisorLogoUrl = input.technicalSupervisorLogoUrl || null;
        }
        if (input.administrativeSupervisorLogoUrl !== undefined) {
          settingsData.administrativeSupervisorLogoUrl = input.administrativeSupervisorLogoUrl || null;
        }
      }

      if (existingSettings.length === 0) {
        // إنشاء إعدادات جديدة
        await db.insert(organizationSettings).values(settingsData);
      } else {
        // تحديث الإعدادات الموجودة
        await db.update(organizationSettings)
          .set(settingsData)
      }

      // مزامنة اسم المنصب واسم المفوض مع حساب المدير التنفيذي/المفوض وجدول المفوضين signatories
      if (input.authorizedSignatory !== undefined || input.signatoryTitle !== undefined || input.executiveDirectorName !== undefined) {
        try {
          const authSigName = input.authorizedSignatory || input.executiveDirectorName;
          const authSigTitle = input.signatoryTitle;

          // البحث عن حساب المدير التنفيذي
          const [execUser] = await db
            .select()
            .from(users)
            .where(
              and(
                isNull(users.deletedAt),
                eq(users.status, "active" as any),
                inArray(users.role, ["executive_director" as any, "general_manager" as any])
              )
            )
            .limit(1);

          if (execUser) {
            const userUpdate: any = {};
            if (authSigName) {
              userUpdate.signatureName = authSigName;
            }
            if (authSigTitle) {
              userUpdate.signatureDepartment = authSigTitle;
            }
            if (Object.keys(userUpdate).length > 0) {
              await db.update(users).set(userUpdate).where(eq(users.id, execUser.id));
            }

            // تحديث جدول المفوضين signatories المربوط
            const sigUpdate: any = {};
            if (authSigName) sigUpdate.name = authSigName;
            if (authSigTitle) sigUpdate.title = authSigTitle;
            if (Object.keys(sigUpdate).length > 0) {
              await db.update(signatories).set(sigUpdate).where(
                or(
                  eq(signatories.userId, execUser.id),
                  and(
                    sql`length(${signatories.email}) > 0`,
                    eq(signatories.email, execUser.email)
                  )!
                )!
              );
            }
          }
        } catch (e) {
          console.error('[updateSettings] Failed to sync executive director user profile:', e);
        }
      }

      invalidateSeoCache();
      return { success: true, message: "تم حفظ إعدادات الجمعية بنجاح" };
    }),

  // رفع الشعار
  uploadLogo: protectedProcedure
    .input(z.object({
      type: z.enum(["logo", "stamp", "secondaryLogo", "technical_supervision", "admin_supervision"]),
      fileData: z.string(), // Base64 encoded file
      fileName: z.string(),
      mimeType: z.string(),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من صلاحية المستخدم بحسب الصلاحيات الفعلية الدقيقة دون تجاوز
      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);

      const canUploadBranding = 
        userPermissions.includes("*") ||
        userPermissions.includes("settings_branding.upload_logos") ||
        userPermissions.includes("settings_branding.edit");

      const canUploadSupervision =
        userPermissions.includes("*") ||
        userPermissions.includes("settings_org.edit_supervision") ||
        canUploadBranding;

      const isSupervisionLogo = input.type === "technical_supervision" || input.type === "admin_supervision";
      const hasUploadPerm = isSupervisionLogo ? canUploadSupervision : canUploadBranding;

      if (!hasUploadPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية رفع أو تحديث الشعارات" });
      }

      // استيراد دالة التخزين
      const { storagePut } = await import("../storage");

      // التحقق من نوع الملف المرفوع ليكون صورة صالحة فقط
      const allowedImageMimes = [
        "image/jpeg", "image/png", "image/webp", "image/jpg", "image/pjpeg", "image/x-png",
        "image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence", "image/x-heic",
        "application/heic", "application/octet-stream", ""
      ];
      const allowedImageExtensions = ["jpg", "jpeg", "png", "webp", "heic", "heif"];
      const extension = input.fileName.split(".").pop()?.toLowerCase() || "";

      if (!allowedImageMimes.includes(input.mimeType) && !allowedImageExtensions.includes(extension)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "الملف المرفوع ليس صورة صالحة. يسمح فقط بـ (JPG, JPEG, PNG, WEBP, HEIC, HEIF)."
        });
      }

      // تحويل Base64 إلى Buffer
      const base64Data = input.fileData.replace(/^data:[^;]+;base64,/, "");
      const buffer = Buffer.from(base64Data, "base64");

      // إنشاء اسم فريد للملف
      const timestamp = Date.now();
      const randomSuffix = Math.random().toString(36).substring(2, 8);
      const fileKey = `organization/${input.type}-${timestamp}-${randomSuffix}.${extension}`;

      // رفع الملف
      let url: string;
      try {
        const result = await storagePut(fileKey, buffer, input.mimeType);
        url = result.url;
      } catch (storageError: any) {
        console.error('[uploadLogo] Storage error:', storageError?.message || storageError);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `فشل رفع الملف: ${storageError?.message || 'خطأ في التخزين'}` });
      }

      // تحديث الإعدادات
      const existingSettings = await db.select().from(organizationSettings).limit(1);
      
      const fieldMap = {
        logo: "logoUrl",
        stamp: "stampUrl",
        secondaryLogo: "secondaryLogoUrl",
        technical_supervision: "technicalSupervisorLogoUrl",
        admin_supervision: "administrativeSupervisorLogoUrl",
      };
      
      const updateField = fieldMap[input.type];

      if (existingSettings.length === 0) {
        // إنشاء إعدادات جديدة مع الشعار
        await db.insert(organizationSettings).values({
          organizationName: "الجمعية",
          [updateField]: url,
          updatedBy: ctx.user.id,
        });
      } else {
        // تحديث الشعار في الإعدادات الموجودة
        await db.update(organizationSettings)
          .set({ [updateField]: url, updatedBy: ctx.user.id })
          .where(eq(organizationSettings.id, existingSettings[0].id));
      }

      invalidateSeoCache();
      return { success: true, url };
    }),

  // ==================== مفوضو التوقيع ====================

  // ==================== مفوضو التوقيع ====================

  // جلب مستخدمي النظام مع حالة صلاحية توقيع العقود واستثناء طالبي الخدمة
  getSystemUsers: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

    const systemUsers = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: users.role,
        signatureUrl: users.signatureUrl,
      })
      .from(users)
      .where(
        and(
          ne(users.status, "suspended"),
          ne(users.role, "service_requester")
        )
      );

    const userIds = systemUsers.map((u) => u.id);
    let customRolesMap: Record<number, string[]> = {};

    if (userIds.length > 0) {
      try {
        const userRolesData = await db
          .select({
            userId: userRoleAssignments.userId,
            roleName: roles.nameAr,
          })
          .from(userRoleAssignments)
          .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
          .where(
            sql`${userRoleAssignments.userId} IN (${sql.join(userIds.map((id) => sql`${id}`), sql`, `)})`
          );

        for (const item of userRolesData) {
          if (item.userId && item.roleName) {
            if (!customRolesMap[item.userId]) {
              customRolesMap[item.userId] = [];
            }
            customRolesMap[item.userId].push(item.roleName);
          }
        }
      } catch (e) {
        // إذا كان هناك خطأ في جدول الأدوار المخصصة لا يتوقف جلب المستخدمين
      }
    }

    const result = await Promise.all(
      systemUsers.map(async (u) => {
        const userPerms = await calculateUserPermissions(u.id);
        const hasContractSignPermission = userPerms.includes("contracts.sign");
        const customRoles = customRolesMap[u.id] || [];
        return {
          ...u,
          customRoles,
          hasContractSignPermission,
        };
      })
    );

    return result;
  }),

  // تبديل/منح/سحب صلاحية توقيع العقود لمستخدم معين
  toggleUserContractSignPermission: protectedProcedure
    .input(z.object({
      userId: z.number(),
      granted: z.boolean(),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const allowedRoles = ["admin", "super_admin", "system_admin", "general_manager", "projects_office", "corporate_comm"];
      if (!allowedRoles.includes(ctx.user.role)) {
        const userPermissions = await calculateUserPermissions(ctx.user.id);
        const hasSignersPerm = 
          userPermissions.includes("settings.edit") ||
          userPermissions.includes("settings_org.edit_signers") ||
          userPermissions.includes("settings_org.signers_add");
        if (!hasSignersPerm) {
          throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعديل صلاحيات التوقيع" });
        }
      }

      // حذف أي سجل مباشر سابق لهذه الصلاحية لهذا المستخدم
      await db.delete(userPermissions).where(
        and(
          eq(userPermissions.userId, input.userId),
          eq(userPermissions.permissionId, "contracts.sign")
        )
      );

      if (input.granted) {
        // التأكد من وجود الصلاحية في جدول permissions
        const [existingPerm] = await db.select().from(permissions).where(eq(permissions.id, "contracts.sign")).limit(1);
        if (!existingPerm) {
          await db.insert(permissions).values({
            id: "contracts.sign",
            moduleId: "contracts",
            action: "sign",
            nameAr: "توقيع العقود",
            nameEn: "Sign Contracts",
          });
        }

        await db.insert(userPermissions).values({
          userId: input.userId,
          permissionId: "contracts.sign",
          granted: true,
          grantedBy: ctx.user.id,
        });
      }

      return {
        success: true,
        message: input.granted
          ? "تم منح صلاحية توقيع العقود للمستخدم بنجاح"
          : "تم سحب صلاحية توقيع العقود من المستخدم بنجاح",
      };
    }),

  // جلب جميع المفوضين مع التحقق من صلاحية توقيع العقود
  getSignatories: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

    await ensureSignatoriesUserIdColumn(db);

    let signatoryList: any[] = [];
    try {
      signatoryList = await db
        .select({
          id: signatories.id,
          name: signatories.name,
          title: signatories.title,
          nationalId: signatories.nationalId,
          phone: signatories.phone,
          email: signatories.email,
          address: signatories.address,
          signatureUrl: signatories.signatureUrl,
          isDefault: signatories.isDefault,
          isActive: signatories.isActive,
          userId: signatories.userId,
        })
        .from(signatories)
        .where(eq(signatories.isActive, true))
        .orderBy(signatories.sortOrder);
    } catch (err) {
      signatoryList = await db
        .select({
          id: signatories.id,
          name: signatories.name,
          title: signatories.title,
          nationalId: signatories.nationalId,
          phone: signatories.phone,
          email: signatories.email,
          address: signatories.address,
          signatureUrl: signatories.signatureUrl,
          isDefault: signatories.isDefault,
          isActive: signatories.isActive,
        })
        .from(signatories)
        .where(eq(signatories.isActive, true))
        .orderBy(signatories.sortOrder);
    }

    const result = await Promise.all(
      signatoryList.map(async (sig: any) => {
        let hasContractSignPermission = false;
        let targetUserId = sig.userId || null;
        let effectiveSignatureUrl = sig.signatureUrl;

        let showSignatureInDocuments = true;

        if (!targetUserId && sig.email) {
          const [matchedUser] = await db
            .select({ id: users.id, signatureUrl: users.signatureUrl, showSignatureInDocuments: users.showSignatureInDocuments })
            .from(users)
            .where(eq(users.email, sig.email))
            .limit(1);
          if (matchedUser) {
            targetUserId = matchedUser.id;
            if (matchedUser.showSignatureInDocuments === false || (matchedUser.showSignatureInDocuments as any) === 0) {
              showSignatureInDocuments = false;
            }
            if (!effectiveSignatureUrl && matchedUser.signatureUrl) {
              effectiveSignatureUrl = matchedUser.signatureUrl;
            }
          }
        } else if (targetUserId) {
          const [matchedUser] = await db
            .select({ signatureUrl: users.signatureUrl, showSignatureInDocuments: users.showSignatureInDocuments })
            .from(users)
            .where(eq(users.id, targetUserId))
            .limit(1);
          if (matchedUser) {
            if (matchedUser.showSignatureInDocuments === false || (matchedUser.showSignatureInDocuments as any) === 0) {
              showSignatureInDocuments = false;
            }
            if (!effectiveSignatureUrl && matchedUser.signatureUrl) {
              effectiveSignatureUrl = matchedUser.signatureUrl;
            }
          }
        }

        if (!showSignatureInDocuments) {
          effectiveSignatureUrl = null;
        }

        if (targetUserId) {
          const userPerms = await calculateUserPermissions(targetUserId);
          hasContractSignPermission = userPerms.includes("contracts.sign");
        }

        return {
          ...sig,
          signatureUrl: effectiveSignatureUrl,
          userId: targetUserId,
          hasContractSignPermission,
          showSignatureInDocuments,
        };
      })
    );

    return result;
  }),

  // رفع صورة التوقيع الرقمي للمفوض إلى تخزين OneDrive
  uploadSignatorySignature: protectedProcedure
    .input(z.object({
      fileData: z.string(),
      fileName: z.string(),
      mimeType: z.string(),
    }))
    .mutation(async ({ input, ctx }) => {
      const allowedMimes = [
        "image/jpeg", "image/png", "image/webp", "image/jpg", "image/pjpeg", "image/x-png", "image/svg+xml",
        "image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence", "image/x-heic",
        "application/heic", "application/octet-stream", ""
      ];
      const allowedExts = ["jpg", "jpeg", "png", "webp", "svg", "heic", "heif"];
      const extension = input.fileName.split(".").pop()?.toLowerCase() || "png";

      if (!allowedMimes.includes(input.mimeType) && !allowedExts.includes(extension)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "الملف المرفوع ليس صورة توقيع صالحة. يُسمح فقط بصور (PNG, JPG, WEBP, SVG, HEIC, HEIF)."
        });
      }

      const { storagePut } = await import("../storage");

      const base64Data = input.fileData.replace(/^data:[^;]+;base64,/, "");
      const buffer = Buffer.from(base64Data, "base64");

      const timestamp = Date.now();
      const randomSuffix = Math.random().toString(36).substring(2, 8);
      const fileKey = `signatures/signatory-${ctx.user.id}-${timestamp}-${randomSuffix}.${extension}`;

      let url: string;
      try {
        const result = await storagePut(fileKey, buffer, input.mimeType);
        url = result.url;
      } catch (error: any) {
        console.error('[uploadSignatorySignature] Storage error:', error);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `فشل رفع التوقيع: ${error?.message || 'خطأ في التخزين'}` });
      }

      return { url };
    }),

  // إضافة مفوض جديد
  addSignatory: protectedProcedure
    .input(z.object({
      name: z.string().min(1, "اسم المفوض مطلوب"),
      title: z.string().min(1, "المنصب مطلوب"),
      nationalId: z.string().optional().nullable(),
      phone: z.string().optional().nullable(),
      email: z.string().optional().nullable(),
      address: z.string().optional().nullable(),
      signatureUrl: z.string().optional().nullable(),
      isDefault: z.boolean().optional(),
      userId: z.number().optional().nullable(),
      grantContractSignPermission: z.boolean().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      await ensureSignatoriesUserIdColumn(db);

      // التحقق من الصلاحية الدقيقة
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      const hasSignersPerm = 
        userPermissions.includes("settings_org.signers_add") ||
        userPermissions.includes("*");
      if (!hasSignersPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إضافة مفوض توقيع" });
      }

      // إذا كان المفوض الجديد افتراضي، ألغِ الافتراضي من الآخرين
      if (input.isDefault) {
        await db.update(signatories).set({ isDefault: false }).where(eq(signatories.isDefault, true));
      }

      // حساب الترتيب
      const existingSignatories = await db.select().from(signatories);
      const nextOrder = existingSignatories.length;

      const insertValues: any = {
        name: input.name,
        title: input.title,
        nationalId: input.nationalId || null,
        phone: input.phone || null,
        email: input.email || null,
        address: input.address || null,
        signatureUrl: input.signatureUrl || null,
        isDefault: input.isDefault || false,
        sortOrder: nextOrder,
        createdBy: ctx.user.id,
        userId: null,
      };

      await db.insert(signatories).values(insertValues);

      if (input.isDefault) {
        const existingSettings = await db.select().from(organizationSettings).limit(1);
        if (existingSettings && existingSettings.length > 0) {
          await db.update(organizationSettings).set({
            authorizedSignatory: input.name,
            executiveDirectorName: input.name,
            signatoryTitle: input.title,
          }).where(eq(organizationSettings.id, existingSettings[0].id));
        }
      }

      return { success: true, message: "تم إضافة المفوض بنجاح" };
    }),

  // تحديث مفوض
  updateSignatory: protectedProcedure
    .input(z.object({
      id: z.number(),
      name: z.string().min(1, "اسم المفوض مطلوب"),
      title: z.string().min(1, "المنصب مطلوب"),
      nationalId: z.string().optional().nullable(),
      phone: z.string().optional().nullable(),
      email: z.string().optional().nullable(),
      address: z.string().optional().nullable(),
      signatureUrl: z.string().optional().nullable(),
      isDefault: z.boolean().optional(),
      userId: z.number().optional().nullable(),
      grantContractSignPermission: z.boolean().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      await ensureSignatoriesUserIdColumn(db);

      // التحقق من الصلاحية الدقيقة
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      const hasSignersPerm = 
        userPermissions.includes("settings_org.signers_edit") ||
        userPermissions.includes("*");
      if (!hasSignersPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعديل بيانات المفوض" });
      }

      // إذا كان المفوض افتراضي، ألغِ الافتراضي من الآخرين
      if (input.isDefault) {
        await db.update(signatories).set({ isDefault: false }).where(eq(signatories.isDefault, true));
      }

      const updateValues: any = {
        name: input.name,
        title: input.title,
        nationalId: input.nationalId || null,
        phone: input.phone || null,
        email: input.email || null,
        address: input.address || null,
        signatureUrl: input.signatureUrl || null,
        isDefault: input.isDefault || false,
        userId: null,
      };

      await db.update(signatories)
        .set(updateValues)
        .where(eq(signatories.id, input.id));

      if (input.isDefault) {
        const existingSettings = await db.select().from(organizationSettings).limit(1);
        if (existingSettings && existingSettings.length > 0) {
          await db.update(organizationSettings).set({
            authorizedSignatory: input.name,
            executiveDirectorName: input.name,
            signatoryTitle: input.title,
          }).where(eq(organizationSettings.id, existingSettings[0].id));
        }
      }

      return { success: true, message: "تم تحديث بيانات المفوض بنجاح" };
    }),

  // حذف مفوض (تعطيل)
  deleteSignatory: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من الصلاحية الدقيقة
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      const hasSignersPerm = 
        userPermissions.includes("settings_org.signers_delete") ||
        userPermissions.includes("*");
      if (!hasSignersPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية حذف مفوض التوقيع" });
      }

      // تعطيل بدلاً من الحذف
      await db.update(signatories)
        .set({ isActive: false })
        .where(eq(signatories.id, input.id));

      return { success: true, message: "تم حذف المفوض بنجاح" };
    }),

  // تعيين مفوض افتراضي
  setDefaultSignatory: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من الصلاحية الدقيقة
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      const hasSignersPerm = 
        userPermissions.includes("settings_org.signers_set_default") ||
        userPermissions.includes("*");
      if (!hasSignersPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعيين مفوض التوقيع كافتراضي" });
      }

      // إلغاء الافتراضي من الجميع
      await db.update(signatories).set({ isDefault: false }).where(eq(signatories.isDefault, true));

      // تعيين المفوض الجديد كافتراضي
      await db.update(signatories)
        .set({ isDefault: true })
        .where(eq(signatories.id, input.id));

      return { success: true, message: "تم تعيين المفوض الافتراضي بنجاح" };
    }),
});
