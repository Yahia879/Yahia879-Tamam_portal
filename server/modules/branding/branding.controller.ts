import type { Request, Response } from "express";
import { sdk } from "../../_core/sdk";
import { calculateUserPermissions } from "../../permissions";
import { brandingThemeUpdateInputSchema } from "./branding.validation";
import {
  getBrandIdentityTheme,
  resetBrandIdentityTheme,
  updateBrandIdentityTheme,
} from "./branding.service";

function canEditBranding(permissions: string[]): boolean {
  return (
    permissions.includes("*") ||
    permissions.includes("settings_branding.edit_colors") ||
    permissions.includes("settings_branding.edit")
  );
}

export async function handleGetBrandTheme(_req: Request, res: Response) {
  try {
    const result = await getBrandIdentityTheme();
    res.setHeader("Cache-Control", "public, max-age=60");
    return res.status(200).json(result);
  } catch {
    return res.status(500).json({
      error: "تعذر تحميل إعدادات الهوية البصرية",
      code: "BRANDING_READ_FAILED",
    });
  }
}

export async function handleUpdateBrandTheme(req: Request, res: Response) {
  const user = await sdk.authenticateRequest(req).catch(() => null);
  if (!user) {
    return res.status(401).json({
      error: "يجب تسجيل الدخول لتعديل الهوية البصرية",
      code: "UNAUTHORIZED",
    });
  }

  let permissions: string[] = [];
  try {
    permissions = await calculateUserPermissions(user.id);
  } catch {
    return res.status(500).json({
      error: "تعذر التحقق من الصلاحيات",
      code: "PERMISSION_CHECK_FAILED",
    });
  }

  if (!canEditBranding(permissions)) {
    return res.status(403).json({
      error: "ليس لديك صلاحية تعديل إعدادات الهوية البصرية",
      code: "FORBIDDEN",
    });
  }

  const parsed = brandingThemeUpdateInputSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "بيانات الهوية البصرية غير صالحة",
      code: "VALIDATION_ERROR",
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }

  try {
    const result = await updateBrandIdentityTheme(parsed.data, user.id);
    return res.status(200).json({
      success: true,
      message: "تم حفظ إعدادات الهوية البصرية بنجاح",
      ...result,
    });
  } catch {
    return res.status(500).json({
      error: "تعذر حفظ إعدادات الهوية البصرية",
      code: "BRANDING_SAVE_FAILED",
    });
  }
}

export async function handleResetBrandTheme(req: Request, res: Response) {
  const user = await sdk.authenticateRequest(req).catch(() => null);
  if (!user) {
    return res.status(401).json({
      error: "يجب تسجيل الدخول لاستعادة الهوية البصرية",
      code: "UNAUTHORIZED",
    });
  }

  let permissions: string[] = [];
  try {
    permissions = await calculateUserPermissions(user.id);
  } catch {
    return res.status(500).json({
      error: "تعذر التحقق من الصلاحيات",
      code: "PERMISSION_CHECK_FAILED",
    });
  }

  if (!canEditBranding(permissions)) {
    return res.status(403).json({
      error: "ليس لديك صلاحية استعادة الهوية البصرية الافتراضية",
      code: "FORBIDDEN",
    });
  }

  try {
    const result = await resetBrandIdentityTheme(user.id);
    return res.status(200).json({
      success: true,
      message: "تمت استعادة الهوية البصرية الرسمية بنجاح",
      ...result,
    });
  } catch {
    return res.status(500).json({
      error: "تعذر استعادة الهوية البصرية الافتراضية",
      code: "BRANDING_RESET_FAILED",
    });
  }
}
