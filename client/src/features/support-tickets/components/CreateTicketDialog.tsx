import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Image as ImageIcon,
  LifeBuoy,
  Lightbulb,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useSupportTicketUploads } from "../hooks/useSupportTicketUploads";
import {
  SUPPORT_FILE_ACCEPT,
  type SupportTicketType,
} from "../utils/ticketHelpers";
import { FileThumbnail } from "./FileThumbnail";

interface CreateTicketDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: {
    ticketType: SupportTicketType;
    description: string;
    attachments: string[];
    createdAt: Date;
  }) => void;
  isSubmitting: boolean;
  trigger?: React.ReactNode;
  isEn?: boolean;
  inputId?: string;
  initialType?: SupportTicketType;
}

export function CreateTicketDialog({
  open,
  onOpenChange,
  onSubmit,
  isSubmitting,
  trigger,
  isEn = false,
  inputId = "support-ticket-file-input",
  initialType = "technical_issue",
}: CreateTicketDialogProps) {
  const [ticketType, setTicketType] = useState<SupportTicketType>(initialType);

  useEffect(() => {
    if (open) {
      setTicketType(initialType);
    }
  }, [open, initialType]);
  const [description, setDescription] = useState("");
  const {
    attachments,
    uploading,
    handleFileChange,
    handlePaste,
    removeAttachment,
    clearAttachments,
  } = useSupportTicketUploads(isEn);

  const handleOpenChange = (nextOpen: boolean) => {
    onOpenChange(nextOpen);
    if (!nextOpen && !isSubmitting) {
      setDescription("");
      setTicketType("technical_issue");
      clearAttachments();
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = description.trim();
    if (!trimmed || trimmed.length < 10) {
      toast.error(
        isEn
          ? "Description must be at least 10 characters"
          : "وصف المشكلة أو الطلب يجب ألا يقل عن 10 أحرف"
      );
      return;
    }
    onSubmit({
      ticketType,
      description: trimmed,
      attachments,
      createdAt: new Date(),
    });
  };

  const typeOptions: Array<{
    value: SupportTicketType;
    title: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      value: "technical_issue",
      title: isEn ? "Technical Issue" : "مشكلة فنية",
      desc: isEn
        ? "Portal malfunction, login issue, data error, or other technical difficulty"
        : "عطل بالبوابة، مشكلة بالدخول، خطأ في البيانات أو مشكلة فنية أخرى",
      icon: <AlertCircle className="w-6 h-6" />,
    },
    {
      value: "improvement",
      title: isEn ? "Improvements" : "تحسينات",
      desc: isEn
        ? "Enhance an existing workflow, screen, speed, or usability experience"
        : "تطوير ميزة قائمة أو تحسين سرعة وسهولة استخدام إحدى الصفحات أو الإجراءات",
      icon: <Sparkles className="w-6 h-6" />,
    },
    {
      value: "suggestion",
      title: isEn ? "Suggestion" : "مقترح",
      desc: isEn
        ? "New ideas, requested features, or general feedback for the portal"
        : "فكرة جديدة أو خدمة ترغب بإضافتها أو ملاحظات عامة لتطوير البوابة",
      icon: <Lightbulb className="w-6 h-6" />,
    },
  ];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent
        dir={isEn ? "ltr" : "rtl"}
        showCloseButton={false}
        className="!fixed !top-0 !left-0 !translate-x-0 !translate-y-0 !w-screen !h-[100dvh] !max-w-none !max-h-none !rounded-none !border-none !p-0 !m-0 flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden"
        onOpenAutoFocus={e => e.preventDefault()}
      >
        <div className="w-full sticky top-0 z-50 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 px-4 py-4 sm:px-6 sm:pt-6 sm:pb-4 md:px-10 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
              <LifeBuoy className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-50 !leading-normal py-0.5 truncate">
                {isEn ? "Create New Support Ticket" : "إنشاء تذكرة دعم جديدة"}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                {isEn
                  ? "Please fill out the form below with as much detail as possible."
                  : "يرجى تعبئة النموذج أدناه وتوضيح التفاصيل بأكبر قدر ممكن."}
              </DialogDescription>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => handleOpenChange(false)}
            className="w-10 h-10 shrink-0 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-500" />
          </Button>
        </div>

        <div className="flex-1 w-full overflow-y-auto bg-slate-50/50 dark:bg-slate-900/10">
          <div
            className={`w-full max-w-4xl mx-auto px-3 sm:px-6 py-4 sm:py-8 md:py-12 flex flex-col space-y-6 ${isEn ? "text-left" : "text-right"}`}
          >
            <form
              onSubmit={handleFormSubmit}
              className="space-y-5 sm:space-y-6 bg-white dark:bg-slate-900 p-4 sm:p-6 md:p-8 rounded-2xl border border-slate-200/60 dark:border-slate-800/60 shadow-sm"
            >
              <div className="space-y-3">
                <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block">
                  {isEn ? "Ticket Type" : "نوع التذكرة"}
                </label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
                  {typeOptions.map(option => {
                    const selected = ticketType === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setTicketType(option.value)}
                        className={`p-4 rounded-xl border-2 ${isEn ? "text-left" : "text-right"} transition-all flex items-start gap-3 cursor-pointer ${
                          selected
                            ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                            : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900"
                        }`}
                      >
                        <div
                          className={`p-2 rounded-lg shrink-0 ${
                            selected
                              ? "bg-primary/20 text-primary"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                          }`}
                        >
                          {option.icon}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                            {option.title}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium leading-relaxed">
                            {option.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block">
                  {isEn ? "Description & Details" : "الوصف والتفاصيل"}
                </label>
                <div className="relative">
                  <Textarea
                    placeholder={
                      isEn
                        ? "Please describe the issue, improvement, or suggestion in detail... (minimum 10 characters)"
                        : "يرجى وصف المشكلة الفنية أو التحسين أو المقترح بالتفصيل هنا... (الحد الأدنى 10 أحرف)"
                    }
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    onPaste={handlePaste}
                    maxLength={5000}
                    className={`min-h-[200px] ${isEn ? "text-left" : "text-right"} text-base leading-relaxed p-4 rounded-xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary shadow-xs transition-all bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200`}
                    required
                  />
                  <span
                    className={`absolute bottom-3 ${isEn ? "right-3" : "left-3"} text-xs text-slate-500 dark:text-slate-400 font-semibold bg-slate-100 dark:bg-slate-900 px-2 py-0.5 rounded border border-slate-200/50 dark:border-slate-800/50`}
                  >
                    {description.length} {isEn ? "chars" : "حرف"}
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block">
                  {isEn
                    ? "Attachments (Optional - File, Image, or Video)"
                    : "المرفقات (اختياري - ملف أو صورة أو فيديو)"}
                </label>

                {attachments.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-4 p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200/60 dark:border-slate-800/60">
                    {attachments.map((url, idx) => (
                      <div
                        key={idx}
                        className="relative group aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs"
                      >
                        <FileThumbnail url={url} isEn={isEn} />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <button
                            type="button"
                            onClick={() => removeAttachment(idx)}
                            className="bg-red-600 hover:bg-red-700 text-white rounded-full p-2 shadow-md transition-all cursor-pointer"
                            title={isEn ? "Delete file" : "حذف الملف"}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <label
                  htmlFor={inputId}
                  className={`flex flex-col items-center justify-center w-full h-36 border-2 border-dashed rounded-2xl cursor-pointer transition-all ${
                    uploading
                      ? "border-primary/50 bg-primary/5 cursor-not-allowed"
                      : "border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-900 bg-white dark:bg-slate-950"
                  }`}
                >
                  <div className="flex flex-col items-center justify-center pt-5 pb-6 text-center px-4">
                    {uploading ? (
                      <>
                        <Loader2 className="w-8 h-8 animate-spin text-primary mb-3" />
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                          {isEn
                            ? "Processing and uploading file..."
                            : "جاري معالجة الملف ورفعه..."}
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 mb-2">
                          <ImageIcon className="w-5 h-5" />
                        </div>
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                          {isEn
                            ? "Click to upload a file, image, or video"
                            : "اضغط لرفع ملف أو صورة أو فيديو"}
                        </p>
                        <p className="text-xs text-slate-400 mt-1 font-medium">
                          {isEn
                            ? "Images, videos, PDF, or Office files up to 50MB"
                            : "صور، فيديوهات، PDF أو ملفات Office حتى 50 ميجابايت"}
                        </p>
                      </>
                    )}
                  </div>
                  <input
                    id={inputId}
                    type="file"
                    accept={SUPPORT_FILE_ACCEPT}
                    className="hidden"
                    onChange={handleFileChange}
                    disabled={uploading}
                  />
                </label>
              </div>

              <div
                className={`flex flex-col sm:flex-row sm:items-center sm:justify-start gap-3 pt-5 sm:pt-6 border-t border-slate-200 dark:border-slate-800 ${isEn ? "sm:flex-row" : "sm:flex-row-reverse"}`}
              >
                <Button
                  type="submit"
                  disabled={isSubmitting || uploading}
                  className="w-full sm:w-auto font-bold px-8 h-11 text-base bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm hover:shadow-md transition-all rounded-xl cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2
                        className={`w-4 h-4 animate-spin shrink-0 ${isEn ? "mr-2" : "ml-2"}`}
                      />
                      {isEn ? "Submitting..." : "جاري الإرسال..."}
                    </>
                  ) : isEn ? (
                    "Submit Ticket"
                  ) : (
                    "إرسال التذكرة"
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleOpenChange(false)}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto px-8 h-11 text-base rounded-xl border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                >
                  {isEn ? "Cancel" : "إلغاء"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
