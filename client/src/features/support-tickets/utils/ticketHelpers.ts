export type SupportTicketType = "technical_issue" | "improvement" | "suggestion";
export type SupportTicketStatus = "pending" | "resolved" | "needs_clarification";
export type SupportRequesterType = "service_requester" | "staff";
export type SupportRequesterFilter = "all" | SupportRequesterType;

export interface SupportTicketReplyItem {
  id: string;
  senderId: number;
  senderName: string;
  message: string;
  attachments?: string[];
  createdAt: string;
}

export const FORBIDDEN_UPLOAD_EXTENSIONS = [
  "exe",
  "bat",
  "cmd",
  "sh",
  "msi",
  "dll",
  "scr",
  "vbs",
  "com",
  "bin",
  "jar",
  "app",
  "dmg",
  "elf",
  "js",
  "mjs",
  "cjs",
  "ts",
  "php",
  "py",
  "rb",
  "html",
  "htm",
  "svg",
  "ps1",
];

export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024;
export const SUPPORT_FILE_ACCEPT =
  "image/*,.heic,.heif,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.rar";

export function validateSupportUploadFile(
  file: File,
  isEn = false
): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (FORBIDDEN_UPLOAD_EXTENSIONS.includes(ext)) {
    return isEn
      ? "Unsupported or unsafe file type. Executables and scripts are not allowed."
      : "نوع الملف غير مدعوم أو غير آمن. يُمنع رفع الملفات البرمجية والتنفيذية.";
  }
  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    return isEn
      ? "File size is too large. Maximum allowed is 50MB"
      : "حجم الملف كبير جداً، الحد الأقصى المسموح به هو 50 ميجابايت";
  }
  return null;
}

export function getSafeAttachments(attachments: unknown): string[] {
  if (!attachments) return [];
  if (Array.isArray(attachments)) {
    return attachments.filter((item): item is string => typeof item === "string" && item.length > 0);
  }
  if (typeof attachments === "string") {
    try {
      const parsed = JSON.parse(attachments);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
      }
    } catch {
      if (attachments.startsWith("/") || /^https?:\/\//i.test(attachments)) {
        return [attachments];
      }
    }
  }
  return [];
}

export function getSafeReplies(replies: unknown): SupportTicketReplyItem[] {
  if (!replies) return [];
  if (Array.isArray(replies)) {
    return replies.filter(
      (item): item is SupportTicketReplyItem =>
        Boolean(item && typeof item === "object" && (item as any).id && (item as any).message)
    );
  }
  if (typeof replies === "string") {
    try {
      const parsed = JSON.parse(replies);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is SupportTicketReplyItem =>
            Boolean(item && typeof item === "object" && (item as any).id && (item as any).message)
        );
      }
    } catch {
      return [];
    }
  }
  return [];
}

export function getAttachmentKind(
  url: string
): "image" | "video" | "pdf" | "word" | "excel" | "other" {
  const ext = url.split("?")[0].split(".").pop()?.toLowerCase() || "";
  if (["jpg", "jpeg", "png", "webp", "gif", "heic", "heif"].includes(ext)) {
    return "image";
  }
  if (["mp4", "mov", "avi", "mkv", "webm", "ogg"].includes(ext)) {
    return "video";
  }
  if (ext === "pdf") {
    return "pdf";
  }
  if (["doc", "docx"].includes(ext)) {
    return "word";
  }
  if (["xls", "xlsx"].includes(ext)) {
    return "excel";
  }
  return "other";
}

export function getTicketTypeLabel(type: string, isEn = false): string {
  switch (type) {
    case "technical_issue":
      return isEn ? "Technical Issue" : "مشكلة فنية";
    case "improvement":
      return isEn ? "Improvement" : "تحسينات";
    case "suggestion":
      return isEn ? "Suggestion" : "مقترح";
    default:
      return isEn ? "Support Ticket" : "تذكرة دعم";
  }
}

export function getRequesterType(
  userRole?: string | null,
  explicitType?: string | null
): SupportRequesterType {
  if (explicitType === "service_requester" || explicitType === "staff") {
    return explicitType;
  }
  return userRole === "service_requester" ? "service_requester" : "staff";
}

export function formatRelativeDate(
  dateInput: string | Date,
  isEn = false
): string {
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return isEn ? "Just now" : "الآن";
  if (diffMins < 60) {
    return isEn ? `${diffMins}m ago` : `منذ ${diffMins} د`;
  }
  if (diffHours < 24 && date.getDate() === now.getDate()) {
    return isEn ? `${diffHours}h ago` : `منذ ${diffHours} س`;
  }
  if (diffDays === 1) return isEn ? "Yesterday" : "أمس";
  if (diffDays < 7) {
    return isEn ? `${diffDays}d ago` : `منذ ${diffDays} أيام`;
  }
  return date.toLocaleDateString(isEn ? "en-US" : "ar-SA", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

export function getRoleDisplayLabel(role?: string | null, isEn = false): string {
  switch (role) {
    case "service_requester":
      return isEn ? "Service Requester" : "طالب خدمة";
    case "super_admin":
    case "system_admin":
      return isEn ? "Management" : "إدارة النظام";
    case "projects_office":
    case "project_manager":
      return isEn ? "Projects" : "إدارة المشاريع";
    case "financial":
    case "financial_manager":
      return isEn ? "Financial" : "الإدارة المالية";
    case "field_team":
      return isEn ? "Field Team" : "الفريق الميداني";
    case "quick_response":
      return isEn ? "Quick Response" : "الاستجابة السريعة";
    case "procurement_officer":
      return isEn ? "Procurement" : "المشتريات";
    case "corporate_comm":
      return isEn ? "Communications" : "الاتصال المؤسسي";
    case "executive_director":
    case "general_manager":
      return isEn ? "Executive Management" : "الإدارة التنفيذية";
    default:
      return isEn ? "Staff / Admin" : "إدارة / موظف";
  }
}
