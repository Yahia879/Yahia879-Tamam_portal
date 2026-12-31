import { Download, FileText, Info, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getAttachmentKind } from "../utils/ticketHelpers";

interface AttachmentPreviewModalProps {
  previewDoc: { url: string; title: string } | null;
  onClose: () => void;
  isEn?: boolean;
}

export function AttachmentPreviewModal({
  previewDoc,
  onClose,
  isEn = false,
}: AttachmentPreviewModalProps) {
  if (!previewDoc) return null;

  const kind = getAttachmentKind(previewDoc.url);

  const handleDownload = () => {
    const link = document.createElement("a");
    link.href = previewDoc.url;
    link.download = previewDoc.title;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(
      isEn ? "File downloaded successfully" : "تم تحميل الملف بنجاح"
    );
  };

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative max-w-5xl w-full h-[90vh] flex flex-col items-center bg-slate-900/95 border border-slate-800 rounded-2xl p-2 sm:p-4 shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 bg-slate-800/80 hover:bg-red-600/80 text-white rounded-full p-2.5 transition-all z-10 shadow-lg cursor-pointer"
          title={isEn ? "Close" : "إغلاق"}
        >
          <X className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={handleDownload}
          className="absolute top-4 left-4 bg-slate-800/80 hover:bg-primary/80 text-white rounded-full p-2.5 transition-all flex items-center gap-1.5 px-4 z-10 shadow-lg cursor-pointer"
          title={isEn ? "Download" : "تحميل"}
        >
          <Download className="w-4 h-4" />
          <span className="text-xs font-bold hidden sm:inline">
            {isEn ? "Download" : "تحميل"}
          </span>
        </button>

        <div className="w-full flex-1 flex items-center justify-center p-2 overflow-hidden mt-12 mb-2 min-h-[50vh]">
          {kind === "image" ? (
            <div className="w-full h-full flex items-center justify-center overflow-auto">
              <img
                src={previewDoc.url}
                alt={previewDoc.title}
                className="max-w-full max-h-[70vh] object-contain rounded-lg shadow-md border border-slate-800 bg-white"
              />
            </div>
          ) : kind === "video" ? (
            <div className="w-full h-full flex items-center justify-center">
              <video
                src={previewDoc.url}
                controls
                playsInline
                className="max-w-full max-h-[70vh] rounded-lg shadow-md border border-slate-800 bg-black"
              />
            </div>
          ) : kind === "pdf" ? (
            <iframe
              src={previewDoc.url}
              title={previewDoc.title}
              className="w-full h-full border border-slate-800 rounded-lg bg-white shadow-lg"
            />
          ) : (
            <div className="flex flex-col items-center justify-center p-8 bg-slate-800/70 border border-slate-700/60 rounded-2xl max-w-md w-full text-center shadow-lg">
              <div className="p-4 bg-slate-800 rounded-full mb-4">
                <FileText className="w-12 h-12 text-primary" />
              </div>
              <h3 className="text-base font-bold text-slate-100 mb-2 break-all">
                {previewDoc.title}
              </h3>
              <p className="text-xs text-slate-400 mb-6 max-w-xs leading-relaxed">
                {isEn
                  ? "This file cannot be previewed directly in browser. Please download it to view its content."
                  : "هذا الملف لا يمكن معاينته مباشرة في المتصفح. يرجى تحميله لفتحه واستعراض محتواه."}
              </p>
              <Button
                type="button"
                onClick={handleDownload}
                className="w-full flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                {isEn ? "Download Document" : "تحميل المستند"}
              </Button>
            </div>
          )}
        </div>

        <div className="mt-2 px-3 sm:px-4 py-2.5 w-full border-t border-slate-800/80 bg-slate-950/20 flex flex-col sm:flex-row justify-between items-center gap-1 text-slate-300 text-center sm:text-start">
          <p className="text-xs font-medium flex items-center gap-1.5">
            <Info className="h-4 w-4 text-slate-400 shrink-0" />
            <span className="truncate max-w-[260px] sm:max-w-md">
              {isEn
                ? `Attachment Preview - ${previewDoc.title}`
                : `معاينة المرفق - ${previewDoc.title}`}
            </span>
          </p>
          <p className="text-xs font-bold truncate max-w-[200px]" dir="ltr">
            {previewDoc.title}
          </p>
        </div>
      </div>
    </div>
  );
}
