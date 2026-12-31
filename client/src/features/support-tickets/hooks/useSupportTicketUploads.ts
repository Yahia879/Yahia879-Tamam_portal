import { useCallback, useState } from "react";
import { toast } from "sonner";
import { uploadSupportAttachment } from "../services/supportTicketsApi";
import { validateSupportUploadFile } from "../utils/ticketHelpers";

export function useSupportTicketUploads(isEn = false) {
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  const uploadFile = useCallback(
    async (file: File) => {
      const validationError = validateSupportUploadFile(file, isEn);
      if (validationError) {
        toast.error(validationError);
        return;
      }

      setUploading(true);
      try {
        const data = await uploadSupportAttachment(file, isEn);
        setAttachments(prev => [...prev, data.url]);
        toast.success(
          isEn ? "File uploaded successfully" : "تم رفع الملف بنجاح"
        );
      } catch (error: any) {
        toast.error(
          error?.message ||
            (isEn ? "Error uploading file" : "حدث خطأ أثناء رفع الملف")
        );
      } finally {
        setUploading(false);
      }
    },
    [isEn]
  );

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        await uploadFile(file);
      }
      e.target.value = "";
    },
    [uploadFile]
  );

  const handlePaste = useCallback(
    async (e: React.ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.includes("image")) {
          const file = items[i].getAsFile();
          if (file) {
            const renamed = new File([file], `screenshot-${Date.now()}.png`, {
              type: file.type,
            });
            await uploadFile(renamed);
          }
        }
      }
    },
    [uploadFile]
  );

  const removeAttachment = useCallback((indexToRemove: number) => {
    setAttachments(prev => prev.filter((_, idx) => idx !== indexToRemove));
  }, []);

  const clearAttachments = useCallback(() => {
    setAttachments([]);
  }, []);

  return {
    attachments,
    uploading,
    uploadFile,
    handleFileChange,
    handlePaste,
    removeAttachment,
    clearAttachments,
  };
}
