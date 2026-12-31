import { z } from "zod";

export const SUPPORT_TICKET_TYPES = [
  "technical_issue",
  "improvement",
  "suggestion",
] as const;

export type SupportTicketType = (typeof SUPPORT_TICKET_TYPES)[number];

export const SUPPORT_TICKET_STATUSES = [
  "pending",
  "resolved",
  "needs_clarification",
] as const;

export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

export const SUPPORT_REQUESTER_TYPES = [
  "all",
  "staff",
  "service_requester",
] as const;

export type SupportRequesterFilter = (typeof SUPPORT_REQUESTER_TYPES)[number];

export const SUPPORT_UPLOAD_MAX_SIZE_BYTES = 50 * 1024 * 1024; // 50MB
export const SUPPORT_MAX_ATTACHMENTS = 10;

// Blocks executable and script extensions (including SVG/HTML to prevent stored XSS)
export const SUPPORT_FORBIDDEN_EXTENSION_REGEX =
  /\.(exe|bat|cmd|sh|msi|dll|scr|vbs|com|bin|jar|app|dmg|elf|js|mjs|cjs|ts|php|py|rb|html|htm|svg|ps1)(\?.*)?$/i;

export const SUPPORT_ALLOWED_UPLOAD_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "heic",
  "heif",
  "mp4",
  "webm",
  "ogg",
  "mov",
  "mkv",
  "avi",
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "txt",
  "zip",
  "rar",
] as const;

export const SUPPORT_ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/png",
  "image/x-png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
  "image/x-heic",
  "application/heic",
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
  "video/x-matroska",
  "video/avi",
  "video/x-msvideo",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-rar-compressed",
  "application/octet-stream",
]);

export const supportAttachmentSchema = z
  .string()
  .trim()
  .min(1, "رابط الملف غير صالح")
  .max(2048, "رابط الملف طويل جداً")
  .refine(
    url =>
      (url.startsWith("/") && !url.startsWith("//")) ||
      /^(https?:\/\/)/i.test(url),
    {
      message: "رابط الملف غير صالح",
    }
  )
  .refine(url => !SUPPORT_FORBIDDEN_EXTENSION_REGEX.test(url), {
    message:
      "الملف المرفق غير مدعوم أو غير آمن (يُمنع رفع الملفات البرمجية والتنفيذية)",
  });

export const createSupportTicketInputSchema = z.object({
  ticketType: z.enum(SUPPORT_TICKET_TYPES),
  description: z
    .string()
    .trim()
    .min(10, "وصف المشكلة يجب ألا يقل عن 10 أحرف")
    .max(5000, "وصف المشكلة يجب ألا يتجاوز 5000 حرف"),
  attachments: z
    .array(supportAttachmentSchema)
    .max(SUPPORT_MAX_ATTACHMENTS, `الحد الأقصى للمرفقات هو ${SUPPORT_MAX_ATTACHMENTS} ملفات`)
    .optional(),
  createdAt: z.date().optional(),
});

export const getAllSupportTicketsInputSchema = z
  .object({
    requesterType: z.enum(SUPPORT_REQUESTER_TYPES).optional(),
    ticketType: z.enum(["all", ...SUPPORT_TICKET_TYPES]).optional(),
    status: z.enum(["all", ...SUPPORT_TICKET_STATUSES]).optional(),
  })
  .optional();

export const getSupportTicketByIdInputSchema = z.object({
  id: z.number().int().positive("معرّف التذكرة غير صالح"),
});

export const addSupportTicketReplyInputSchema = z.object({
  ticketId: z.number().int().positive("معرّف التذكرة غير صالح"),
  message: z
    .string()
    .trim()
    .min(1, "الرد لا يمكن أن يكون فارغاً")
    .max(5000, "الرد يجب ألا يتجاوز 5000 حرف"),
  attachments: z
    .array(supportAttachmentSchema)
    .max(SUPPORT_MAX_ATTACHMENTS, `الحد الأقصى للمرفقات هو ${SUPPORT_MAX_ATTACHMENTS} ملفات`)
    .optional(),
  createdAt: z.date().optional(),
});

export const updateSupportTicketStatusInputSchema = z.object({
  ticketId: z.number().int().positive("معرّف التذكرة غير صالح"),
  status: z.enum(SUPPORT_TICKET_STATUSES),
});

export function isAllowedSupportUpload(
  originalName: string,
  mimeType: string
): boolean {
  const extension = originalName.split(".").pop()?.toLowerCase() || "";
  if (
    !SUPPORT_ALLOWED_UPLOAD_EXTENSIONS.includes(
      extension as (typeof SUPPORT_ALLOWED_UPLOAD_EXTENSIONS)[number]
    )
  ) {
    return false;
  }

  const normalizedMime = (mimeType || "").toLowerCase();
  if (!normalizedMime || normalizedMime === "application/octet-stream") {
    return true;
  }

  if (SUPPORT_ALLOWED_MIME_TYPES.has(normalizedMime)) {
    return true;
  }

  return (
    (normalizedMime.startsWith("image/") && normalizedMime !== "image/svg+xml") ||
    normalizedMime.startsWith("video/")
  );
}
