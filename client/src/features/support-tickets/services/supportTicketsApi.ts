import { uploadWithRuntimeLog } from "@/lib/runtimeLog";

export interface UploadSupportAttachmentResult {
  url: string;
  key: string;
}

export async function uploadSupportAttachment(
  file: File,
  isEn = false
): Promise<UploadSupportAttachmentResult> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await uploadWithRuntimeLog("/api/support-tickets/upload", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    let message = isEn ? "Failed to upload file" : "فشل رفع الملف";
    try {
      const errData = await response.json();
      if (errData?.error) {
        message = errData.error;
      }
    } catch {
      // Keep default localized error message
    }
    throw new Error(message);
  }

  return response.json();
}
