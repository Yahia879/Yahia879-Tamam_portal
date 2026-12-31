import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import multer from "multer";
import { sdk } from "../../_core/sdk";
import { checkPermission } from "../../permissions";
import { storagePut } from "../../storage";
import {
  classifyRuntimeHttpException,
  setRuntimeHttpActor,
} from "../../_core/runtime-log";
import { isServiceRequesterRole } from "./support-tickets.service";
import {
  isAllowedSupportUpload,
  SUPPORT_UPLOAD_MAX_SIZE_BYTES,
} from "./support-tickets.validation";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: SUPPORT_UPLOAD_MAX_SIZE_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    if (isAllowedSupportUpload(file.originalname, file.mimetype)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          "نوع الملف غير مسموح به. يسمح بالصور والفيديوهات والمستندات فقط."
        )
      );
    }
  },
}).single("file");

export async function handleUploadSupportAttachment(
  req: Request,
  res: Response
) {
  const user = await sdk.authenticateRequest(req).catch(() => null);
  if (!user) {
    return res.status(401).json({
      error: "يجب تسجيل الدخول لرفع مرفقات الدعم الفني",
      code: "UNAUTHORIZED",
    });
  }

  setRuntimeHttpActor(res, {
    id: user.id,
    role: user.role,
  });

  const isAllowed =
    isServiceRequesterRole(user.role) ||
    (await checkPermission(user.id, "Create_Ticket")) ||
    (await checkPermission(user.id, "View_Tickets"));

  if (!isAllowed) {
    return res.status(403).json({
      error: "ليس لديك صلاحية رفع مرفقات تذاكر الدعم الفني",
      code: "FORBIDDEN",
    });
  }

  upload(req, res, async err => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          error: "حجم الملف كبير جداً. الحد الأقصى المسموح به هو 50 ميجابايت.",
          code: "FILE_TOO_LARGE",
        });
      }
      return res.status(400).json({
        error: "تعذر رفع الملف المرفق",
        code: "UPLOAD_ERROR",
      });
    }
    if (err) {
      return res.status(400).json({
        error: err.message || "نوع الملف غير مدعوم",
        code: "INVALID_FILE_TYPE",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: "لم يتم رفع أي ملف",
        code: "FILE_REQUIRED",
      });
    }

    try {
      const ext = (req.file.originalname.split(".").pop() || "bin")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      const randomSuffix = randomBytes(12).toString("hex");
      const fileKey = `support-tickets/${Date.now()}-${randomSuffix}.${ext}`;

      const { url } = await storagePut(
        fileKey,
        req.file.buffer,
        req.file.mimetype
      );

      return res.status(200).json({ url, key: fileKey });
    } catch (error) {
      classifyRuntimeHttpException(res, "SUPPORT_UPLOAD_STORAGE_FAILED", error);
      console.error("Support ticket attachment upload failed");
      return res.status(500).json({
        error: "فشل معالجة الملف المرفوع",
        code: "UPLOAD_STORAGE_FAILED",
      });
    }
  });
}
