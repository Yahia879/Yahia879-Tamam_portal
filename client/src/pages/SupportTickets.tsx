import {
  AttachmentPreviewModal,
  RequesterSupportView,
  getRequesterType,
  getRoleDisplayLabel,
  getTicketTypeLabel,
  type SupportRequesterFilter,
  type SupportTicketType,
} from "@/features/support-tickets";
import { uploadWithRuntimeLog } from "@/lib/runtimeLog";
import React, { useState, useEffect, useRef } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import BeneficiaryLayout from "@/components/BeneficiaryLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import {
  LifeBuoy,
  Plus,
  MessageSquare,
  Paperclip,
  CheckCircle2,
  AlertCircle,
  Clock,
  Send,
  Trash2,
  User,
  Image as ImageIcon,
  Loader2,
  FileQuestion,
  ShieldAlert,
  FileText,
  X,
  Search,
  Filter,
  Info,
  Lightbulb,
  Download,
  Languages,
  Sparkles,
  Building2
} from "lucide-react";

const getSafeAttachments = (attachments: any): string[] => {
  if (!attachments) return [];
  if (Array.isArray(attachments)) return attachments;
  if (typeof attachments === "string") {
    try {
      const parsed = JSON.parse(attachments);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      if (attachments.startsWith("http")) {
        return [attachments];
      }
    }
  }
  return [];
};

const getSafeReplies = (replies: any): any[] => {
  if (!replies) return [];
  if (Array.isArray(replies)) return replies;
  if (typeof replies === "string") {
    try {
      const parsed = JSON.parse(replies);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return [];
    }
  }
  return [];
};

const renderFileThumbnail = (url: string, isEn?: boolean) => {
  const extension = url.split(".").pop()?.toLowerCase() || "";
  const isImage = ["png", "jpg", "jpeg", "webp", "gif"].includes(extension);
  const isVideo = ["mp4", "mov", "avi", "mkv", "webm"].includes(extension);

  if (isImage) {
    return <img src={url} alt="attachment" className="w-full h-full object-cover" />;
  }

  if (isVideo) {
    return (
      <div className="w-full h-full bg-slate-950 flex items-center justify-center relative">
        <video src={url} className="w-full h-full object-cover opacity-80" muted />
        <span className="absolute bottom-1 right-1 text-[9px] bg-black/60 text-white px-1 rounded">{isEn ? "Video" : "فيديو"}</span>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-slate-50 flex flex-col items-center justify-center p-2 border border-slate-100">
      <FileText className="w-8 h-8 text-slate-400 mb-1" />
      <span className="text-[10px] text-slate-550 font-medium truncate max-w-full uppercase">{extension}</span>
    </div>
  );
};

export default function SupportTickets() {
  const { user } = useAuth();
  const utils = trpc.useUtils();

  const isQuickResponse =
    user?.role === "quick_response" ||
    ((user as any)?.customRoleNameAr || "").includes("استجابة") ||
    ((user as any)?.customRoleNameEn || "").toLowerCase().includes("quick_response");

  const [quickResponseLang, setQuickResponseLang] = useState<"ar" | "en">(() => {
    return (localStorage.getItem("quick-response-lang") as "ar" | "en") || "ar";
  });

  const isEn = isQuickResponse && quickResponseLang === "en";

  const handleToggleQuickResponseLang = () => {
    const nextLang = quickResponseLang === "ar" ? "en" : "ar";
    setQuickResponseLang(nextLang);
    localStorage.setItem("quick-response-lang", nextLang);
    window.dispatchEvent(new Event("storage"));
  };

  useEffect(() => {
    const handleStorageChange = () => {
      const stored = localStorage.getItem("quick-response-lang") as "ar" | "en";
      if (stored && (stored === "ar" || stored === "en")) {
        setQuickResponseLang(stored);
      }
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  const isServiceRequester = user?.role === "service_requester";

  const userPermissions = (user as any)?.permissions ?? [];
  const hasCreate = userPermissions.includes("Create_Ticket") || userPermissions.includes("*");
  const hasView = userPermissions.includes("View_Tickets") || userPermissions.includes("*");

  // State
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [ticketType, setTicketType] = useState<SupportTicketType>("technical_issue");
  const [description, setDescription] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const idParam = Number(params.get("ticketId"));
    return Number.isInteger(idParam) && idParam > 0 ? idParam : null;
  });
  const [replyMessage, setReplyMessage] = useState("");
  const [replyAttachments, setReplyAttachments] = useState<string[]>([]);
  const [replyUploading, setReplyUploading] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{ url: string; title: string } | null>(null);

  // Search & Filter State
  const [faqSearch, setFaqSearch] = useState("");
  const [adminStatusFilter, setAdminStatusFilter] = useState<string>("all");
  const [adminTypeFilter, setAdminTypeFilter] = useState<string>("all");
  const [adminRequesterFilter, setAdminRequesterFilter] = useState<SupportRequesterFilter>("all");
  const [adminSearchQuery, setAdminSearchQuery] = useState("");

  // Queries
  const { data: myTickets, isLoading: loadingMyTickets } = trpc.supportTickets.getMyTickets.useQuery(undefined, {
    enabled: hasCreate && !hasView,
    refetchInterval: 15000,
  });

  const { data: allTickets, isLoading: loadingAllTickets } = trpc.supportTickets.getAllTickets.useQuery(undefined, {
    enabled: hasView,
    refetchInterval: 15000,
  });

  const { data: selectedTicket, isLoading: loadingTicketDetails } = trpc.supportTickets.getTicketById.useQuery(
    { id: selectedTicketId || 0 },
    { enabled: !!selectedTicketId, refetchInterval: 15000 }
  );

  // Mutations
  const createTicketMutation = trpc.supportTickets.createTicket.useMutation({
    onSuccess: () => {
      toast.success(isEn ? "Support ticket submitted successfully." : "تم تقديم تذكرة الدعم الفني بنجاح.");
      setIsCreateOpen(false);
      setDescription("");
      setAttachments([]);
      utils.supportTickets.getMyTickets.invalidate();
      if (hasView) {
        utils.supportTickets.getAllTickets.invalidate();
      }
    },
    onError: (err) => {
      toast.error(err.message || (isEn ? "Failed to create ticket" : "فشل إنشاء التذكرة"));
    },
  });

  const addReplyMutation = trpc.supportTickets.addReply.useMutation({
    onSuccess: () => {
      setReplyMessage("");
      setReplyAttachments([]);
      utils.supportTickets.getTicketById.invalidate({ id: selectedTicketId || 0 });
      utils.supportTickets.getAllTickets.invalidate();
      utils.supportTickets.getMyTickets.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || (isEn ? "Failed to send reply" : "فشل إرسال الرد"));
    },
  });

  const updateStatusMutation = trpc.supportTickets.updateStatus.useMutation({
    onSuccess: () => {
      toast.success(isEn ? "Ticket status updated successfully." : "تم تحديث حالة التذكرة بنجاح.");
      utils.supportTickets.getTicketById.invalidate({ id: selectedTicketId || 0 });
      utils.supportTickets.getAllTickets.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || (isEn ? "Failed to update status" : "فشل تحديث الحالة"));
    },
  });

  // تنظيف الردود التالفة عند أول تحميل (للمسؤولين فقط)
  const cleanupMutation = trpc.supportTickets.cleanupReplies.useMutation({
    onSuccess: (data) => {
      if (data.fixedCount > 0) {
        console.log(`[Support] Cleaned up corrupted replies in ${data.fixedCount} tickets`);
        utils.supportTickets.getAllTickets.invalidate();
        utils.supportTickets.getMyTickets.invalidate();
        if (selectedTicketId) {
          utils.supportTickets.getTicketById.invalidate({ id: selectedTicketId });
        }
      }
    },
  });
  const cleanupRanRef = useRef(false);
  useEffect(() => {
    if (hasView && !cleanupRanRef.current) {
      cleanupRanRef.current = true;
      cleanupMutation.mutate();
    }
  }, [hasView]);

  // File Upload Handlers
  const uploadFile = async (file: File) => {
    // Client-side validation: accept images, videos, and files, prevent executables
    const executableExtensions = [
      "exe", "bat", "cmd", "sh", "msi", "dll", "scr", "vbs", "com", "bin", "jar", "app", "dmg", "elf"
    ];
    const fileExtension = file.name.split(".").pop()?.toLowerCase() || "";
    if (executableExtensions.includes(fileExtension)) {
      toast.error(isEn ? "Unsupported or unsafe file type. Executables are not allowed." : "نوع الملف غير مدعوم أو غير آمن. يُمنع رفع الملفات البرمجية والتنفيذية.");
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      toast.error(isEn ? "File size is too large. Maximum allowed is 50MB" : "حجم الملف كبير جداً، الحد الأقصى المسموح به هو 50 ميجابايت");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "support-tickets");

      const response = await uploadWithRuntimeLog("/api/support-tickets/upload", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || (isEn ? "Failed to upload file" : "فشل رفع الملف"));
      }

      const data = await response.json();
      setAttachments((prev) => [...prev, data.url]);
      toast.success(isEn ? "File uploaded successfully" : "تم رفع الملف بنجاح");
    } catch (error: any) {
      toast.error(error.message || (isEn ? "Error uploading file" : "حدث خطأ أثناء رفع الملف"));
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await uploadFile(e.target.files[0]);
    }
  };

  const uploadReplyFile = async (file: File) => {
    const executableExtensions = [
      "exe", "bat", "cmd", "sh", "msi", "dll", "scr", "vbs", "com", "bin", "jar", "app", "dmg", "elf"
    ];
    const fileExtension = file.name.split(".").pop()?.toLowerCase() || "";
    if (executableExtensions.includes(fileExtension)) {
      toast.error(isEn ? "Unsupported or unsafe file type. Executables are not allowed." : "نوع الملف غير مدعوم أو غير آمن. يُمنع رفع الملفات البرمجية والتنفيذية.");
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      toast.error(isEn ? "File size is too large. Maximum allowed is 50MB" : "حجم الملف كبير جداً، الحد الأقصى المسموح به هو 50 ميجابايت");
      return;
    }

    setReplyUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "support-tickets");

      const response = await uploadWithRuntimeLog("/api/support-tickets/upload", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || (isEn ? "Failed to upload file" : "فشل رفع الملف"));
      }

      const data = await response.json();
      setReplyAttachments((prev) => [...prev, data.url]);
      toast.success(isEn ? "File uploaded successfully" : "تم رفع الملف بنجاح");
    } catch (error: any) {
      toast.error(error.message || (isEn ? "Error uploading file" : "حدث خطأ أثناء رفع الملف"));
    } finally {
      setReplyUploading(false);
    }
  };

  const handleReplyFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await uploadReplyFile(e.target.files[0]);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf("image") !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          const renamedFile = new File([file], `screenshot-${Date.now()}.png`, { type: file.type });
          await uploadFile(renamedFile);
        }
      }
    }
  };

  const removeAttachment = (indexToRemove: number) => {
    setAttachments((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleSubmitTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim() || description.length < 10) {
      toast.error(isEn ? "Problem description must be at least 10 characters" : "وصف المشكلة يجب ألا يقل عن 10 أحرف");
      return;
    }
    createTicketMutation.mutate({
      ticketType,
      description,
      attachments,
      createdAt: new Date(),
    });
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicketId) return;
    if (!replyMessage.trim() && replyAttachments.length === 0) return;
    addReplyMutation.mutate({
      ticketId: selectedTicketId,
      message: replyMessage.trim() || (isEn ? "File/document attached" : "تم إرفاق ملف/مستند"),
      attachments: replyAttachments,
      createdAt: new Date(),
    });
  };

  const handleStatusChange = (status: "pending" | "resolved" | "needs_clarification") => {
    if (!selectedTicketId) return;
    updateStatusMutation.mutate({
      ticketId: selectedTicketId,
      status,
    });
  };

  const handleViewAttachment = (url: string) => {
    if (!url) return;
    const filename = decodeURIComponent(url.split("/").pop() || "مرفق");
    setPreviewDoc({ url, title: filename });
  };

  const getFileTypeFromUrl = (url: string) => {
    const ext = url.split("?")[0].split(".").pop()?.toLowerCase() || "";
    if (["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) {
      return "image";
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
  };

  const handleDownloadPreview = () => {
    if (!previewDoc) return;
    const link = document.createElement("a");
    link.href = previewDoc.url;
    link.download = previewDoc.title;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(isEn ? "File downloaded successfully" : "تم تحميل الملف بنجاح");
  };

  // Status badge renderer
  const renderStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return (
          <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/30 dark:text-blue-400 dark:border-blue-800 gap-1.5 font-bold rounded-full text-xs py-0.5 px-2.5 shrink-0">
            <Clock className="w-3.5 h-3.5 animate-spin" style={{ animationDuration: '6s' }} />
            {isEn ? "Pending" : "قيد الانتظار"}
          </Badge>
        );
      case "resolved":
        return (
          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 gap-1.5 font-bold rounded-full text-xs py-0.5 px-2.5 shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isEn ? "Resolved" : "تم الحل"}
          </Badge>
        );
      case "needs_clarification":
        return (
          <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 gap-1.5 font-bold rounded-full text-xs py-0.5 px-2.5 shrink-0">
            <AlertCircle className="w-3.5 h-3.5 animate-bounce" />
            {isEn ? "Needs Clarification" : "تحتاج توضيح"}
          </Badge>
        );
      default:
        return <Badge variant="secondary" className="rounded-full text-xs py-0.5 px-2.5 shrink-0">{status}</Badge>;
    }
  };

  // User Ticket Stats Calculations
  const userTotal = myTickets?.length || 0;
  const userPending = myTickets?.filter(t => t.status === "pending").length || 0;
  const userResolved = myTickets?.filter(t => t.status === "resolved").length || 0;
  const userNeedsClarification = myTickets?.filter(t => t.status === "needs_clarification").length || 0;

  // Admin Ticket Stats Calculations
  const adminTotal = allTickets?.length || 0;
  const adminPending = allTickets?.filter(t => t.status === "pending").length || 0;
  const adminResolved = allTickets?.filter(t => t.status === "resolved").length || 0;
  const adminNeedsClarification = allTickets?.filter(t => t.status === "needs_clarification").length || 0;

  const totalTicketsCount = hasView ? adminTotal : userTotal;
  const pendingTicketsCount = hasView ? adminPending : userPending;
  const resolvedTicketsCount = hasView ? adminResolved : userResolved;
  const needsClarificationTicketsCount = hasView ? adminNeedsClarification : userNeedsClarification;

  const statsCards = [
    {
      label: isEn ? "All Tickets" : "جميع التذاكر",
      value: totalTicketsCount,
      icon: <LifeBuoy className="w-4 h-4 md:w-5 md:h-5" />,
      iconBg: "bg-blue-100 dark:bg-blue-950/40 text-blue-600",
    },
    {
      label: isEn ? "Pending" : "قيد الانتظار",
      value: pendingTicketsCount,
      icon: <Clock className="w-4 h-4 md:w-5 md:h-5" />,
      iconBg: "bg-amber-100 dark:bg-amber-950/40 text-amber-600",
    },
    {
      label: isEn ? "Resolved" : "تم الحل",
      value: resolvedTicketsCount,
      icon: <CheckCircle2 className="w-4 h-4 md:w-5 md:h-5" />,
      iconBg: "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600",
    },
    {
      label: isEn ? "Needs Clarification" : "تحتاج توضيح",
      value: needsClarificationTicketsCount,
      icon: <AlertCircle className="w-4 h-4 md:w-5 md:h-5" />,
      iconBg: "bg-rose-100 dark:bg-rose-950/40 text-rose-600",
    },
  ];

  // FAQ Items
  const faqItems = isEn ? [
    {
      q: "How can I submit a new technical support ticket?",
      a: "You can submit a new ticket by clicking 'Contact Support' at the top of the page, choosing the ticket type (technical issue or suggestion), filling in the details, and attaching relevant files.",
    },
    {
      q: "What is the expected response time for a ticket?",
      a: "The support team reviews and responds to tickets within 24 hours at most. You will be notified as soon as a new reply is posted.",
    },
    {
      q: "What do the different ticket statuses mean?",
      a: "Statuses reflect progress: (Pending) means under review, (Resolved) means the issue was resolved and closed, (Needs Clarification) means support needs additional information from you.",
    },
    {
      q: "Can I reopen a ticket after it has been resolved?",
      a: "Yes, if a ticket status was changed to 'Resolved' but the issue persists, simply post a new reply in the ticket and it will automatically reopen for follow-up.",
    },
  ] : [
    {
      q: "كيف يمكنني تقديم تذكرة دعم فني جديدة؟",
      a: "يمكنك تقديم تذكرة جديدة بالضغط على زر 'تواصل مع الدعم الفني' في أعلى الصفحة، ثم اختيار نوع الطلب (مشكلة فنية أو مقترح)، وكتابة التفاصيل وإرفاق الملفات اللازمة.",
    },
    {
      q: "ما هي الفترة الزمنية المتوقعة للرد على التذكرة؟",
      a: "يعمل فريق الدعم الفني على مراجعة التذاكر والرد عليها خلال 24 ساعة كحد أقصى. سيتم إرسال إشعار لك فور إضافة أي رد جديد من قبل الفريق المتابع.",
    },
    {
      q: "ماذا تعني الحالات المختلفة للتذكرة؟",
      a: "تتغير حالة التذكرة لتعبر عن تقدم العمل: (قيد الانتظار) تعني أن التذكرة تحت المراجعة، (تم الحل) تعني أنه تم معالجة المشكلة وإغلاق البلاغ بنجاح، (تحتاج توضيح) تعني أن الدعم يحتاج معلومات إضافية منك.",
    },
    {
      q: "هل يمكنني إعادة فتح التذكرة بعد إغلاقها؟",
      a: "نعم، إذا تم تحويل حالة التذكرة إلى 'تم الحل' ولكن المشكلة لا تزال مستمرة، يمكنك كتابة رد توضيحي إضافي داخل نفس التذكرة وسيعاد فتحها تلقائياً لمتابعتها مجدداً.",
    },
  ];

  // Filtered FAQs based on user search query
  const filteredFaqs = faqItems.filter((faq) => {
    if (!faqSearch.trim()) return true;
    const q = faqSearch.toLowerCase();
    return faq.q.toLowerCase().includes(q) || faq.a.toLowerCase().includes(q);
  });

  // Filtered tickets on admin dashboard
  const filteredTickets = allTickets?.filter((ticket) => {
    // Requester source filter (staff/admin vs service_requester)
    const ticketSource = getRequesterType((ticket as any).userRole, (ticket as any).requesterType);
    if (adminRequesterFilter !== "all" && ticketSource !== adminRequesterFilter) {
      return false;
    }
    // Status filter
    if (adminStatusFilter !== "all" && ticket.status !== adminStatusFilter) {
      return false;
    }
    // Type filter
    if (adminTypeFilter !== "all" && ticket.ticketType !== adminTypeFilter) {
      return false;
    }
    // Search query
    if (adminSearchQuery.trim()) {
      const q = adminSearchQuery.toLowerCase();
      const matchId = ticket.id.toString().includes(q);
      const matchUser = ticket.userName?.toLowerCase().includes(q) || false;
      const matchDesc = ticket.description.toLowerCase().includes(q);
      return matchId || matchUser || matchDesc;
    }
    return true;
  });

  const adminStaffCount = allTickets?.filter(t => getRequesterType((t as any).userRole, (t as any).requesterType) === "staff").length || 0;
  const adminRequesterCount = allTickets?.filter(t => getRequesterType((t as any).userRole, (t as any).requesterType) === "service_requester").length || 0;

  const renderTypeBadgeIcon = (type: string, sizeClass = "w-3.5 h-3.5") => {
    if (type === "technical_issue") return <AlertCircle className={`${sizeClass} text-rose-500 shrink-0`} />;
    if (type === "improvement") return <Sparkles className={`${sizeClass} text-teal-600 shrink-0`} />;
    return <Lightbulb className={`${sizeClass} text-emerald-500 shrink-0`} />;
  };

  const renderRequesterSourceBadge = (role?: string | null, explicitType?: string | null) => {
    const source = getRequesterType(role, explicitType);
    if (source === "service_requester") {
      return (
        <Badge
          variant="outline"
          className="bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/30 dark:text-teal-300 dark:border-teal-800 gap-1 font-bold rounded-full text-[10px] py-0 px-2 shrink-0"
        >
          <User className="w-3 h-3" />
          {isEn ? "Service Requester" : "طالب خدمة"}
        </Badge>
      );
    }
    return (
      <Badge
        variant="outline"
        className="bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/30 dark:text-indigo-300 dark:border-indigo-800 gap-1 font-bold rounded-full text-[10px] py-0 px-2 shrink-0"
      >
        <Building2 className="w-3 h-3" />
        {getRoleDisplayLabel(role, isEn)}
      </Badge>
    );
  };

  if (!user) {
    return (
      <DashboardLayout tabletNavigation>
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6">
          <Loader2 className="w-12 h-12 animate-spin text-primary mb-4" />
          <p className="text-gray-500 font-bold">{isEn ? "Loading and verifying data..." : "جاري تحميل البيانات والتحقق منها..."}</p>
        </div>
      </DashboardLayout>
    );
  }

  if (isServiceRequester && !hasView) {
    return <RequesterSupportView />;
  }

  if (!hasCreate && !hasView) {
    return (
      <DashboardLayout tabletNavigation>
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6">
          <ShieldAlert className="w-16 h-16 text-destructive mb-4 animate-pulse" />
          <h2 className="text-2xl font-black text-gray-800 mb-2">{isEn ? "Access Denied" : "غير مصرح لك بالوصول"}</h2>
          <p className="text-gray-600 font-semibold">{isEn ? "You do not have permission to view or create support tickets." : "ليس لديك صلاحية لعرض أو تقديم تذاكر الدعم الفني."}</p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout tabletNavigation>
      <div className={`w-full min-w-0 max-w-7xl mx-auto overflow-x-hidden space-y-5 sm:space-y-6 px-3 sm:px-6 py-2 md:py-4 ${isEn ? "text-left" : "text-right"}`} dir={isEn ? "ltr" : "rtl"}>
        {/* Banner / Header */}
        <div className="relative overflow-hidden rounded-2xl gradient-hero text-white p-4 sm:p-6 md:p-8 shadow-md">
          {/* Brand geometric pattern overlay */}
          <div className="absolute inset-0 islamic-pattern pointer-events-none" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-6">
            <div className="space-y-2 min-w-0">
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight flex items-center gap-2.5 sm:gap-3 !leading-normal py-1">
                <LifeBuoy className="w-7 h-7 sm:w-9 sm:h-9 text-white/85 animate-pulse shrink-0" />
                <span>{isEn ? "Technical Support Center" : "مركز الدعم الفني"}</span>
              </h1>
              <p className="text-white/90 max-w-xl text-sm md:text-base leading-relaxed font-medium">
                {hasView
                  ? (isEn
                      ? "Support tickets administration portal: follow up user issues, replies, and status updates."
                      : "لوحة إدارة تذاكر الدعم الفني، متابعة بلاغات المستخدمين، الردود وتحديث حالات الطلبات والمقترحات الواردة.")
                  : (isEn
                      ? "Welcome to Technical Support. We are here to help! You can submit a ticket for any issue or suggest improvements."
                      : "مرحباً بك في مركز الدعم. نحن هنا لمساعدتك! يمكنك تقديم تذكرة لمشكلة فنية تواجهها، أو اقتراح ميزة ترغب بإضافتها.")}
              </p>
            </div>

            <div className="flex items-center gap-3 flex-wrap">


              {/* User Create Ticket Button */}
              {hasCreate && (
                <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
                  <DialogTrigger asChild>
                    <Button className="w-full md:w-auto min-h-11 bg-white hover:bg-white/95 text-primary gap-2 font-bold px-5 sm:px-6 py-3 sm:py-5 text-sm sm:text-base shadow-lg hover:shadow-xl hover:scale-[1.02] transition-all shrink-0">
                      <Plus className="w-5 h-5" />
                      {isEn ? "Contact Support" : "تواصل مع الدعم الفني"}
                    </Button>
                  </DialogTrigger>
                  <DialogContent
                    dir={isEn ? "ltr" : "rtl"}
                    showCloseButton={false}
                    className="!fixed !top-0 !left-0 !translate-x-0 !translate-y-0 !w-screen !h-[100dvh] !max-w-none !max-h-none !rounded-none !border-none !p-0 !m-0 flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden"
                    onOpenAutoFocus={(e) => e.preventDefault()}
                  >
                    {/* Modal Header */}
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
                            {isEn ? "Please fill out the form below with as much detail as possible." : "يرجى تعبئة النموذج أدناه وتوضيح التفاصيل بأكبر قدر ممكن."}
                          </DialogDescription>
                        </div>
                      </div>
                      
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setIsCreateOpen(false)}
                        className="w-10 h-10 shrink-0 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <X className="w-5 h-5 text-slate-550" />
                      </Button>
                    </div>

                    <div className="flex-1 w-full overflow-y-auto bg-slate-50/50 dark:bg-slate-900/10">
                      <div className={`w-full max-w-4xl mx-auto px-3 sm:px-6 py-4 sm:py-8 md:py-12 flex flex-col space-y-6 sm:space-y-8 ${isEn ? "text-left" : "text-right"}`}>
                        <form onSubmit={handleSubmitTicket} className={`space-y-5 sm:space-y-6 ${isEn ? "text-left" : "text-right"} bg-white dark:bg-slate-900 p-4 sm:p-6 md:p-8 rounded-2xl border border-slate-200/60 dark:border-slate-800/60 shadow-sm`}>
                          
                          {/* Custom Ticket Type Chooser */}
                          <div className="space-y-3">
                            <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block">{isEn ? "Ticket Type" : "نوع التذكرة"}</label>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <button
                                type="button"
                                onClick={() => setTicketType("technical_issue")}
                                className={`p-4 rounded-xl border-2 ${isEn ? "text-left" : "text-right"} transition-all flex items-start gap-3 ${
                                  ticketType === "technical_issue"
                                    ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                                    : "border-slate-250 dark:border-slate-800 hover:border-slate-350 dark:hover:border-slate-700 bg-white dark:bg-slate-900"
                                }`}
                              >
                                <div className={`p-2 rounded-lg shrink-0 ${
                                  ticketType === "technical_issue" ? "bg-primary/20 text-primary" : "bg-slate-100 dark:bg-slate-850 text-slate-500"
                                }`}>
                                  <AlertCircle className="w-5 h-5" />
                                </div>
                                <div>
                                  <div className="font-bold text-base text-slate-950 dark:text-white">{isEn ? "Technical Issue" : "مشكلة فنية"}</div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium leading-relaxed">{isEn ? "Portal malfunction, login issue, data error, or other technical difficulty" : "عطل بالبوابة، مشكلة بالدخول، خطأ في البيانات أو مشكلة فنية أخرى"}</div>
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => setTicketType("improvement")}
                                className={`p-4 rounded-xl border-2 ${isEn ? "text-left" : "text-right"} transition-all flex items-start gap-3 ${
                                  ticketType === "improvement"
                                    ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                                    : "border-slate-250 dark:border-slate-800 hover:border-slate-350 dark:hover:border-slate-700 bg-white dark:bg-slate-900"
                                }`}
                              >
                                <div className={`p-2 rounded-lg shrink-0 ${
                                  ticketType === "improvement" ? "bg-primary/20 text-primary" : "bg-slate-100 dark:bg-slate-850 text-slate-500"
                                }`}>
                                  <Sparkles className="w-5 h-5" />
                                </div>
                                <div>
                                  <div className="font-bold text-base text-slate-950 dark:text-white">{isEn ? "Improvements" : "تحسينات"}</div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium leading-relaxed">{isEn ? "Enhance an existing feature, workflow, speed, or usability" : "تطوير ميزة قائمة أو تحسين سرعة وسهولة استخدام الصفحات"}</div>
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => setTicketType("suggestion")}
                                className={`p-4 rounded-xl border-2 ${isEn ? "text-left" : "text-right"} transition-all flex items-start gap-3 ${
                                  ticketType === "suggestion"
                                    ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                                    : "border-slate-250 dark:border-slate-800 hover:border-slate-350 dark:hover:border-slate-700 bg-white dark:bg-slate-900"
                                }`}
                              >
                                <div className={`p-2 rounded-lg shrink-0 ${
                                  ticketType === "suggestion" ? "bg-primary/20 text-primary" : "bg-slate-100 dark:bg-slate-850 text-slate-500"
                                }`}>
                                  <Lightbulb className="w-5 h-5" />
                                </div>
                                <div>
                                  <div className="font-bold text-base text-slate-950 dark:text-white">{isEn ? "Suggestion" : "مقترح"}</div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium leading-relaxed">{isEn ? "New requested features or general feedback for the portal" : "فكرة جديدة أو ميزة ترغب بإضافتها أو ملاحظات عامة"}</div>
                                </div>
                              </button>
                            </div>
                          </div>

                          {/* Description field */}
                          <div className="space-y-2">
                            <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block">{isEn ? "Description & Details" : "الوصف والتفاصيل"}</label>
                            <div className="relative">
                              <Textarea
                                placeholder={isEn ? "Please describe the technical issue or suggestion in detail... (minimum 10 characters)" : "يرجى وصف المشكلة الفنية أو المقترح بالتفصيل هنا... (الحد الأدنى 10 أحرف)"}
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                onPaste={handlePaste}
                                className={`min-h-[220px] ${isEn ? "text-left" : "text-right"} text-base leading-relaxed p-4 rounded-xl border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary shadow-xs transition-all bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200`}
                                required
                              />
                              <span className={`absolute bottom-3 ${isEn ? "right-3" : "left-3"} text-xs text-slate-500 dark:text-slate-400 font-semibold bg-slate-100 dark:bg-slate-900 px-2 py-0.5 rounded border border-slate-200/50 dark:border-slate-800/50`}>
                                {description.length} {isEn ? "chars" : "حرف"}
                              </span>
                            </div>
                          </div>

                          {/* Attachments */}
                          <div className="space-y-4">
                            <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block">{isEn ? "Attachments & Supporting Files" : "المرفقات والملفات الداعمة"}</label>
                            
                            {attachments.length > 0 && (
                              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-4 p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200/60 dark:border-slate-800/60">
                                {attachments.map((url, idx) => (
                                  <div key={idx} className="relative group aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-850 bg-white dark:bg-slate-900 shadow-2xs hover:shadow-xs transition-all">
                                    {renderFileThumbnail(url, isEn)}
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                      <button
                                        type="button"
                                        onClick={() => removeAttachment(idx)}
                                        className="bg-red-650 hover:bg-red-700 text-white rounded-full p-2 shadow-md transform scale-90 group-hover:scale-100 transition-all hover:scale-105"
                                        title={isEn ? "Delete file" : "حذف الملف"}
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            <div className="flex items-center justify-center w-full">
                              <label
                                htmlFor="support-file-input"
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
                                      <p className="text-sm font-bold text-slate-700 dark:text-slate-300">{isEn ? "Processing and uploading file..." : "جاري معالجة الملف ورفعه..."}</p>
                                      <p className="text-xs text-slate-400 mt-1 font-semibold">{isEn ? "Please wait a moment" : "الرجاء الانتظار قليلاً"}</p>
                                    </>
                                  ) : (
                                    <>
                                      <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-850 flex items-center justify-center text-slate-550 mb-2">
                                        <ImageIcon className="w-5 h-5 text-slate-500" />
                                      </div>
                                      <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                                        {isEn ? "Click to upload a file, image, or video" : "اضغط لرفع ملف أو صورة أو فيديو"}
                                      </p>
                                      <p className="text-xs text-slate-400 mt-1 font-medium">
                                        {isEn ? "You can attach images, videos, or PDFs up to 50MB" : "يمكنك إرفاق صور، فيديوهات، أو ملفات PDF حتى 50 ميجابايت"}
                                      </p>
                                    </>
                                  )}
                                </div>
                                <input
                                  id="support-file-input"
                                  type="file"
                                  accept="image/*,.heic,.heif,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                                  className="hidden"
                                  onChange={handleFileChange}
                                  disabled={uploading}
                                />
                              </label>
                            </div>
                          </div>

                          {/* Footer buttons */}
                          <div className={`flex flex-col sm:flex-row sm:items-center sm:justify-start gap-3 pt-5 sm:pt-6 border-t border-slate-200 dark:border-slate-800 ${isEn ? "sm:flex-row" : "sm:flex-row-reverse"}`}>
                            <Button
                              type="submit"
                              disabled={createTicketMutation.isPending || uploading}
                              className="w-full sm:w-auto font-bold px-8 h-11 text-base bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm hover:shadow-md transition-all rounded-xl"
                            >
                              {createTicketMutation.isPending ? (
                                <>
                                  <Loader2 className={`w-4 h-4 animate-spin shrink-0 ${isEn ? "mr-2" : "ml-2"}`} />
                                  {isEn ? "Submitting..." : "جاري الإرسال..."}
                                </>
                              ) : (
                                isEn ? "Submit Ticket" : "إرسال التذكرة"
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setIsCreateOpen(false)}
                              disabled={createTicketMutation.isPending}
                              className="w-full sm:w-auto px-8 h-11 text-base rounded-xl border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors"
                            >
                              {isEn ? "Cancel" : "إلغاء"}
                            </Button>
                          </div>
                        </form>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
            </div>
          </div>
        </div>

        {/* Stats Cards Row */}
        {hasView && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
            {statsCards.map((stat) => (
              <Card key={stat.label} className="border border-slate-200/80 dark:border-slate-800/80 shadow-xs overflow-hidden bg-white dark:bg-slate-900 rounded-2xl">
                <CardContent className="p-3 md:p-4 text-right">
                  <div className="flex items-center gap-2.5 md:gap-3.5">
                    <div className={`w-8 h-8 md:w-10 md:h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${stat.iconBg}`}>
                      {stat.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] md:text-xs text-muted-foreground truncate font-semibold">{stat.label}</p>
                      <p className="text-lg md:text-xl font-black text-slate-800 dark:text-slate-100 truncate mt-0.5">{stat.value}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* ======================================================== */}
        {/* 1. واجهة المستخدمين (طالبي الخدمة) */}
        {/* ======================================================== */}
        {hasCreate && !hasView && (
          <div className="space-y-6">
            <div className={`grid grid-cols-1 lg:grid-cols-3 gap-6 ${selectedTicketId ? "lg:min-h-[70vh]" : ""}`}>
              {/* My Tickets List (1/3 width) */}
              <div className="lg:col-span-1 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 !leading-normal py-1">
                    <MessageSquare className="w-5 h-5 text-slate-500" />
                    {isEn ? "My Active Tickets" : "تذاكرك الحالية"}
                    {myTickets && myTickets.length > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold border border-slate-200 dark:border-slate-700">
                        {myTickets.length}
                      </span>
                    )}
                  </h2>
                </div>

                {loadingMyTickets ? (
                  <div className="space-y-3">
                    {[1, 2].map((i) => (
                      <Card key={i} className="animate-pulse bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <CardContent className="h-28 rounded-xl" />
                      </Card>
                    ))}
                  </div>
                ) : myTickets && myTickets.length > 0 ? (
                  <div className={`space-y-3 max-h-[65vh] overflow-y-auto ${isEn ? "pl-1" : "pr-1"}`}>
                    {myTickets.map((ticket) => (
                      <div
                        key={ticket.id}
                        className={`cursor-pointer transition-all border p-4 rounded-xl relative shadow-2xs hover:shadow-xs ${isEn ? "text-left" : "text-right"} ${
                          selectedTicketId === ticket.id
                            ? "border-primary bg-primary/5 ring-1 ring-primary/10"
                            : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700"
                        } ${
                          ticket.status === "pending"
                            ? (isEn ? "border-l-4 border-l-blue-500" : "border-r-4 border-r-blue-500")
                            : ticket.status === "resolved"
                            ? (isEn ? "border-l-4 border-l-emerald-500" : "border-r-4 border-r-emerald-500")
                            : (isEn ? "border-l-4 border-l-rose-500" : "border-r-4 border-r-rose-500")
                        }`}
                        onClick={() => setSelectedTicketId(ticket.id)}
                      >
                        <div className={`flex justify-between items-start gap-2 ${isEn ? "flex-row" : "flex-row-reverse"}`}>
                          {renderStatusBadge(ticket.status)}
                          <div className={`space-y-1 ${isEn ? "text-left" : "text-right"}`}>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-slate-400 font-mono">#{ticket.id}</span>
                              <span className="text-[10px] text-slate-400 font-medium">
                                • {new Date(ticket.createdAt).toLocaleDateString(isEn ? "en-US" : "ar-SA")}
                              </span>
                            </div>
                            <h3 className={`font-bold text-slate-800 dark:text-slate-200 text-sm !leading-normal py-0.5 flex items-center gap-1.5 ${isEn ? "justify-start" : "justify-end"}`}>
                              {isEn && renderTypeBadgeIcon(ticket.ticketType)}
                              <span>{getTicketTypeLabel(ticket.ticketType, isEn)}</span>
                              {!isEn && renderTypeBadgeIcon(ticket.ticketType)}
                            </h3>
                          </div>
                        </div>
                        <p className="text-xs text-slate-605 dark:text-slate-400 truncate mt-2 font-medium">{ticket.description}</p>
                        {getSafeReplies(ticket.replies).length > 0 && (
                          <div className={`mt-2 text-xs text-primary flex items-center gap-1.5 font-bold ${isEn ? "justify-start" : "justify-end"}`}>
                            {isEn && <MessageSquare className="w-3.5 h-3.5" />}
                            <span>
                              {isEn
                                ? `${getSafeReplies(ticket.replies).length} message${getSafeReplies(ticket.replies).length > 1 ? "s" : ""} & replies`
                                : `يوجد ${getSafeReplies(ticket.replies).length} ردود ومراسلات`}
                            </span>
                            {!isEn && <MessageSquare className="w-3.5 h-3.5" />}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center p-12 text-center bg-white dark:bg-slate-900 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl shadow-3xs">
                    <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 mb-4 animate-bounce">
                      <FileQuestion className="w-8 h-8" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-800 dark:text-slate-200 mb-1">{isEn ? "No support tickets yet" : "لا توجد تذاكر دعم فني بعد"}</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mb-6 leading-relaxed font-medium">
                      {isEn
                        ? "If you encounter any technical issue or wish to suggest portal enhancements, you can create a support ticket anytime."
                        : "إذا واجهت أي مشكلة فنية أو أردت تقديم اقتراح لتحسين البوابة، يمكنك إنشاء تذكرة دعم فني جديدة في أي وقت."}
                    </p>
                    <Button onClick={() => setIsCreateOpen(true)} className="btn-primary flex items-center gap-2 px-6">
                      <Plus className="w-4 h-4" />
                      {isEn ? "Create First Ticket" : "إنشاء تذكرتك الأولى"}
                    </Button>
                  </div>
                )}
              </div>

              {/* Ticket Detail & Replies Panel (2/3 width) */}
              <div className="lg:col-span-2 min-w-0">
                {selectedTicketId && selectedTicket ? (
                  <div className="flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden h-[76dvh] min-h-[460px] max-h-[760px] lg:h-[70vh]">
                    {/* Panel Header */}
                    <div className="pt-4 pb-3 px-3.5 sm:pt-5 sm:pb-3.5 sm:px-5 border-b border-slate-100 dark:border-slate-800 flex items-start sm:items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/50 shrink-0">
                      <div className={`space-y-1 min-w-0 ${isEn ? "text-left" : "text-right"}`}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono bg-slate-200 dark:bg-slate-850 px-2 py-0.5 rounded text-slate-500">#{selectedTicket.id}</span>
                          <h3 className="text-base font-bold text-slate-900 dark:text-white !leading-normal py-0.5 flex items-center gap-1.5">
                            {renderTypeBadgeIcon(selectedTicket.ticketType, "w-4 h-4")}
                            <span>{getTicketTypeLabel(selectedTicket.ticketType, isEn)}</span>
                          </h3>
                          {renderStatusBadge(selectedTicket.status)}
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                          {isEn
                            ? `Submitted: ${new Date(selectedTicket.createdAt).toLocaleString("en-US")}`
                            : `تاريخ التقديم: ${new Date(selectedTicket.createdAt).toLocaleString("ar-SA")}`}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setSelectedTicketId(null)}
                        className="w-8 h-8 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-800/80"
                      >
                        <X className="w-4 h-4 text-slate-500" />
                      </Button>
                    </div>

                    {/* Scrollable Content */}
                    <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 bg-slate-50/10 dark:bg-slate-900/10">
                      <div className="space-y-4 sm:space-y-5">
                        {/* Description Card */}
                        <div className={`bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-xl p-3.5 sm:p-4 ${isEn ? "text-left" : "text-right"} space-y-3 shadow-2xs`}>
                          <div className="font-bold text-slate-800 dark:text-slate-200 text-xs pb-1.5 border-b border-slate-100 dark:border-slate-850 flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-primary" />
                            <span>{isEn ? "Your Report Details:" : "تفاصيل بلاغك:"}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-350 text-sm leading-relaxed whitespace-pre-wrap font-medium break-words [word-break:break-word]">
                            {selectedTicket.description}
                          </p>
                          
                          {/* Attachments */}
                          {getSafeAttachments(selectedTicket.attachments).length > 0 && (
                            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-850">
                              <span className="text-xs font-bold text-slate-450 dark:text-slate-500 block mb-2 flex items-center gap-1.5">
                                <Paperclip className="w-3.5 h-3.5" />
                                {isEn
                                  ? `Attachments (${getSafeAttachments(selectedTicket.attachments).length})`
                                  : `المرفقات (${getSafeAttachments(selectedTicket.attachments).length})`}
                              </span>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {getSafeAttachments(selectedTicket.attachments).map((url, idx) => (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() => handleViewAttachment(url)}
                                    className="block border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden hover:opacity-90 bg-white dark:bg-slate-900 aspect-square shadow-2xs w-full text-right p-0 focus:outline-none"
                                  >
                                    {renderFileThumbnail(url, isEn)}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="relative flex items-center justify-center my-4">
                          <Separator className="w-full" />
                          <span className="absolute bg-slate-50 dark:bg-slate-900 px-3 text-[9px] font-bold text-slate-400 tracking-wider">
                            {isEn ? "Replies & Correspondence" : "الردود والمراسلات"}
                          </span>
                        </div>

                        {/* Conversation List */}
                        <div className="space-y-4">
                          {getSafeReplies(selectedTicket.replies).length > 0 ? (
                            <div className="space-y-4">
                              {getSafeReplies(selectedTicket.replies).map((reply) => {
                                const isMe = reply.senderId === user?.id;
                                return (
                                  <div
                                    key={reply.id}
                                    className={`flex gap-3 max-w-[85%] ${
                                      isMe
                                        ? (isEn ? "ml-auto flex-row-reverse" : "mr-auto flex-row-reverse")
                                        : (isEn ? "mr-auto" : "ml-auto")
                                    }`}
                                  >
                                    <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 flex items-center justify-center shrink-0">
                                      <User className="w-4 h-4 text-slate-500" />
                                    </div>
                                    <div className="space-y-1">
                                      <div
                                        className={`rounded-2xl p-3.5 text-sm leading-relaxed shadow-2xs ${
                                          isMe
                                            ? (isEn ? "bg-primary text-primary-foreground rounded-tl-none" : "bg-primary text-primary-foreground rounded-tr-none")
                                            : (isEn ? "bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-slate-800/60 rounded-tr-none" : "bg-white dark:bg-slate-955 text-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-slate-800/60 rounded-tl-none")
                                        }`}
                                      >
                                        <p className="whitespace-pre-wrap font-medium break-words [word-break:break-word]">{reply.message}</p>
                                        {getSafeAttachments((reply as any).attachments).length > 0 && (
                                          <div className={`mt-3 pt-2.5 border-t ${isMe ? 'border-white/20' : 'border-slate-100 dark:border-slate-800'} grid grid-cols-2 gap-1.5 min-w-[180px]`}>
                                            {getSafeAttachments((reply as any).attachments).map((url, index) => (
                                              <button
                                                key={index}
                                                type="button"
                                                onClick={() => handleViewAttachment(url)}
                                                className="block border border-slate-200/50 dark:border-slate-800/50 rounded-lg overflow-hidden hover:opacity-90 bg-white dark:bg-slate-900 aspect-square shadow-3xs w-full text-right p-0 focus:outline-none"
                                              >
                                                {renderFileThumbnail(url, isEn)}
                                              </button>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                      <span className={`text-[9px] font-bold block ${isMe ? (isEn ? "text-right" : "text-left") : (isEn ? "text-left" : "text-right")} text-slate-400`}>
                                        {reply.senderName} • {new Date(reply.createdAt).toLocaleTimeString(isEn ? "en-US" : "ar-SA", { hour: "numeric", minute: "2-digit" })}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="text-center text-xs text-slate-400 dark:text-slate-500 py-8">
                              {isEn
                                ? "No replies on this ticket yet. The support team will respond to you shortly."
                                : "لا توجد ردود على هذه التذكرة بعد. سيقوم فريق الدعم بالرد عليك قريباً."}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 dark:border-slate-850 bg-slate-50 dark:bg-slate-900 flex flex-col shrink-0">
                      {/* Attached files preview list */}
                      {replyAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 p-3 bg-slate-100/50 dark:bg-slate-950/50 border-b border-slate-150 dark:border-slate-850">
                          {replyAttachments.map((url, idx) => (
                            <div key={idx} className="relative group w-14 h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
                              {renderFileThumbnail(url, isEn)}
                              <button
                                type="button"
                                onClick={() => setReplyAttachments(prev => prev.filter((_, i) => i !== idx))}
                                className="absolute top-0 right-0 bg-red-650 hover:bg-red-700 text-white rounded-bl-lg p-1 transition-all"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      
                      <form onSubmit={handleSendReply} className="p-4 flex items-center gap-3">
                        <input
                          type="file"
                          id="user-reply-file-input"
                          accept="image/*,.heic,.heif,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                          className="hidden"
                          onChange={handleReplyFileChange}
                          disabled={replyUploading}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => document.getElementById("user-reply-file-input")?.click()}
                          disabled={replyUploading}
                          className="h-11 w-11 shrink-0 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-800 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-850"
                        >
                          {replyUploading ? (
                            <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          ) : (
                            <Paperclip className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                          )}
                        </Button>

                        <Input
                          value={replyMessage}
                          onChange={(e) => setReplyMessage(e.target.value)}
                          placeholder={isEn ? "Type a reply or inquiry for the support team..." : "اكتب استفساراً أو رداً إضافياً لفريق الدعم..."}
                          className={`flex-grow bg-white dark:bg-slate-900 ${isEn ? "text-left pl-4" : "text-right pr-4"} h-11 rounded-xl border-slate-200 dark:border-slate-800 text-sm max-md:text-base`}
                          required={replyAttachments.length === 0}
                        />
                        <Button type="submit" size="icon" className="h-11 w-11 shrink-0 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm" disabled={addReplyMutation.isPending || replyUploading}>
                          {addReplyMutation.isPending ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Send className={`w-4 h-4 transform ${isEn ? "" : "rotate-180"}`} />
                          )}
                        </Button>
                      </form>
                    </div>
                  </div>
                ) : (
                  /* Placeholder when no ticket is selected */
                  <div className="flex flex-col items-center justify-center h-full min-h-[40vh] text-center bg-white dark:bg-slate-900 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl p-8">
                    <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 mb-4">
                      <MessageSquare className="w-8 h-8" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {isEn ? "Select a ticket to view details" : "اختر تذكرة لعرض التفاصيل"}
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed font-medium">
                      {isEn
                        ? "Click on any ticket from the list to view its details, conversation history, and responses."
                        : "اضغط على أي تذكرة من القائمة لعرض تفاصيلها والردود والمراسلات المتعلقة بها."}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* FAQ Section - Below the main grid */}
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 !leading-normal py-1">
                <FileQuestion className="w-5 h-5 text-slate-550" />
                {isEn ? "Frequently Asked Questions" : "الأسئلة الشائعة"}
              </h2>
              <Card className="border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs bg-white dark:bg-slate-900 rounded-2xl">
                <div className="p-4 bg-slate-50/50 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-850">
                  <div className="relative max-w-md">
                    <Input
                      value={faqSearch}
                      onChange={(e) => setFaqSearch(e.target.value)}
                      placeholder={isEn ? "Search frequently asked questions..." : "ابحث في الأسئلة الشائعة..."}
                      className={`h-10 sm:h-9 ${isEn ? "text-left pl-10 pr-4" : "text-right pr-10 pl-4"} rounded-lg bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-xs max-md:text-base`}
                    />
                    <Search className={`w-4 h-4 text-slate-400 absolute top-2.5 ${isEn ? "left-3" : "right-3"}`} />
                  </div>
                </div>
                <CardContent className={`p-4 pt-1 ${isEn ? "text-left" : "text-right"}`}>
                  {filteredFaqs.length > 0 ? (
                    <Accordion type="single" collapsible className="w-full">
                      {filteredFaqs.map((item, idx) => (
                        <AccordionItem key={idx} value={`item-${idx}`} className="border-b border-slate-100 dark:border-slate-850 last:border-0 py-1">
                          <AccordionTrigger className={`${isEn ? "text-left" : "text-right"} hover:no-underline font-bold text-slate-700 dark:text-slate-350 text-sm py-3.5 leading-relaxed hover:text-primary transition-colors`}>
                            {item.q}
                          </AccordionTrigger>
                          <AccordionContent className={`text-slate-650 dark:text-slate-400 text-xs leading-relaxed pt-1 pb-3.5 font-medium ${isEn ? "text-left" : "text-right"}`}>
                            {item.a}
                          </AccordionContent>
                        </AccordionItem>
                      ))}
                    </Accordion>
                  ) : (
                    <div className="text-center py-8 text-slate-400 dark:text-slate-500 text-xs font-semibold">
                      {isEn ? "No matching search results found." : "لا توجد نتائج بحث مطابقة."}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* 2. لوحة تحكم المسؤول (Admins) */}
        {/* ======================================================== */}
        {hasView && (
          <div className="space-y-6">
            {/* Advanced Admin Filters & Source Switcher */}
            <Card className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm rounded-2xl">
              <CardContent className={`p-4 space-y-3.5 ${isEn ? "text-left" : "text-right"}`}>
                {/* Clear Segmented Tabs: All / Staff & Admin / Service Requesters */}
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <button
                    type="button"
                    onClick={() => setAdminRequesterFilter("all")}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                      adminRequesterFilter === "all"
                        ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white shadow-xs"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700"
                    }`}
                  >
                    <LifeBuoy className="w-4 h-4 shrink-0" />
                    <span>{isEn ? "All Tickets" : "الكل"}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-black ${
                      adminRequesterFilter === "all"
                        ? "bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900"
                        : "bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                    }`}>
                      {allTickets?.length || 0}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAdminRequesterFilter("staff")}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                      adminRequesterFilter === "staff"
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                        : "bg-indigo-50/70 text-indigo-700 border-indigo-200/80 hover:bg-indigo-100/70 dark:bg-indigo-950/30 dark:text-indigo-300 dark:border-indigo-800/60"
                    }`}
                  >
                    <Building2 className="w-4 h-4 shrink-0" />
                    <span>{isEn ? "Staff & Admin" : "الموظفين والإدارة"}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-black ${
                      adminRequesterFilter === "staff"
                        ? "bg-white/25 text-white"
                        : "bg-indigo-200/70 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200"
                    }`}>
                      {adminStaffCount}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAdminRequesterFilter("service_requester")}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                      adminRequesterFilter === "service_requester"
                        ? "bg-teal-600 text-white border-teal-600 shadow-xs"
                        : "bg-teal-50/70 text-teal-700 border-teal-200/80 hover:bg-teal-100/70 dark:bg-teal-950/30 dark:text-teal-300 dark:border-teal-800/60"
                    }`}
                  >
                    <User className="w-4 h-4 shrink-0" />
                    <span>{isEn ? "Service Requesters" : "طالبي الخدمة (المستفيدين)"}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-black ${
                      adminRequesterFilter === "service_requester"
                        ? "bg-white/25 text-white"
                        : "bg-teal-200/70 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200"
                    }`}>
                      {adminRequesterCount}
                    </span>
                  </button>
                </div>

                {/* Search + Status + Type */}
                <div className="flex flex-col md:flex-row gap-3">
                  {/* Search Input */}
                  <div className="flex-1 relative">
                    <Search className={`absolute ${isEn ? "left-3.5" : "right-3.5"} top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400`} />
                    <Input
                      value={adminSearchQuery}
                      onChange={(e) => setAdminSearchQuery(e.target.value)}
                      placeholder={isEn ? "Search by ticket #, sender name, or content..." : "ابحث برقم التذكرة، اسم المرسل، أو محتوى التذكرة..."}
                      className={`${isEn ? "pl-10 pr-4 text-left" : "pr-10 pl-4 text-right"} h-10 rounded-xl bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-sm max-md:text-base font-medium`}
                    />
                  </div>

                  {/* Dropdowns */}
                  <div className="flex flex-col sm:flex-row gap-3">
                    {/* Status Dropdown */}
                    <Select value={adminStatusFilter} onValueChange={(val) => setAdminStatusFilter(val)}>
                      <SelectTrigger className="w-full sm:w-44 h-10 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-sm font-semibold">
                        <SelectValue placeholder={isEn ? "Ticket Status" : "حالة التذكرة"} />
                      </SelectTrigger>
                      <SelectContent className="text-sm font-semibold">
                        <SelectItem value="all">{isEn ? `All Statuses (${allTickets?.length || 0})` : `جميع الحالات (${allTickets?.length || 0})`}</SelectItem>
                        <SelectItem value="pending">{isEn ? `Pending (${allTickets?.filter(t => t.status === "pending").length || 0})` : `قيد الانتظار (${allTickets?.filter(t => t.status === "pending").length || 0})`}</SelectItem>
                        <SelectItem value="resolved">{isEn ? `Resolved (${allTickets?.filter(t => t.status === "resolved").length || 0})` : `تم الحل (${allTickets?.filter(t => t.status === "resolved").length || 0})`}</SelectItem>
                        <SelectItem value="needs_clarification">{isEn ? `Needs Clarification (${allTickets?.filter(t => t.status === "needs_clarification").length || 0})` : `تحتاج توضيح (${allTickets?.filter(t => t.status === "needs_clarification").length || 0})`}</SelectItem>
                      </SelectContent>
                    </Select>

                    {/* Type Dropdown */}
                    <Select value={adminTypeFilter} onValueChange={(val) => setAdminTypeFilter(val)}>
                      <SelectTrigger className="w-full sm:w-44 h-10 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-sm font-semibold">
                        <SelectValue placeholder={isEn ? "Ticket Type" : "نوع التذكرة"} />
                      </SelectTrigger>
                      <SelectContent className="text-sm font-semibold">
                        <SelectItem value="all">{isEn ? `All Types (${allTickets?.length || 0})` : `جميع الأنواع (${allTickets?.length || 0})`}</SelectItem>
                        <SelectItem value="technical_issue">{isEn ? `Technical Issues (${allTickets?.filter(t => t.ticketType === "technical_issue").length || 0})` : `مشاكل فنية (${allTickets?.filter(t => t.ticketType === "technical_issue").length || 0})`}</SelectItem>
                        <SelectItem value="improvement">{isEn ? `Improvements (${allTickets?.filter(t => t.ticketType === "improvement").length || 0})` : `تحسينات (${allTickets?.filter(t => t.ticketType === "improvement").length || 0})`}</SelectItem>
                        <SelectItem value="suggestion">{isEn ? `Suggestions (${allTickets?.filter(t => t.ticketType === "suggestion").length || 0})` : `مقترحات (${allTickets?.filter(t => t.ticketType === "suggestion").length || 0})`}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Tickets List Column (1/3 width) */}
              <div className="lg:col-span-1 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 !leading-normal py-1">
                  <MessageSquare className="w-5 h-5 text-slate-550" />
                  {isEn ? "Incoming Tickets List" : "قائمة التذاكر الواردة"}
                </h2>
                <div className="flex items-center gap-2 text-[10px] font-bold">
                  <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300">
                    <span className="w-2 h-2 rounded-full bg-teal-500" />
                    {isEn ? "Requester" : "مستفيد"}
                  </span>
                  <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300">
                    <span className="w-2 h-2 rounded-full bg-indigo-400" />
                    {isEn ? "Staff" : "موظف"}
                  </span>
                </div>
              </div>

              {/* Tickets List */}
              {loadingAllTickets ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <Card key={i} className="animate-pulse bg-white dark:bg-slate-900 border border-slate-200">
                      <CardContent className="h-24 rounded-xl" />
                    </Card>
                  ))}
                </div>
              ) : filteredTickets && filteredTickets.length > 0 ? (
                <div className={`space-y-2.5 max-h-[70vh] overflow-y-auto ${isEn ? "pr-1.5" : "pl-1.5"}`}>
                  {filteredTickets.map((ticket) => {
                    const isBeneficiaryTicket =
                      getRequesterType((ticket as any).userRole, (ticket as any).requesterType) === "service_requester";
                    const isSelected = selectedTicketId === ticket.id;

                    return (
                      <div
                        key={ticket.id}
                        className={`cursor-pointer transition-all border p-3.5 rounded-xl relative shadow-2xs hover:shadow-xs space-y-2 ${isEn ? "text-left" : "text-right"} ${
                          isSelected
                            ? "border-primary bg-primary/5 ring-1 ring-primary/15"
                            : isBeneficiaryTicket
                              ? "border-teal-200/80 dark:border-teal-800/70 bg-teal-50/25 dark:bg-teal-950/15 hover:border-teal-300 dark:hover:border-teal-700"
                              : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-300/80 dark:hover:border-indigo-700/60"
                        } ${
                          isBeneficiaryTicket
                            ? (isEn ? "border-l-4 border-l-teal-500" : "border-r-4 border-r-teal-500")
                            : (isEn ? "border-l-4 border-l-indigo-400" : "border-r-4 border-r-indigo-400")
                        }`}
                        onClick={() => setSelectedTicketId(ticket.id)}
                      >
                        {/* Row 1: Ticket # & date | Status badge */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
                            <span className="font-mono font-bold text-slate-600 dark:text-slate-300">#{ticket.id}</span>
                            <span className="opacity-50">•</span>
                            <span className="truncate font-medium">
                              {new Date(ticket.createdAt).toLocaleDateString(isEn ? "en-US" : "ar-SA")}
                            </span>
                          </div>
                          {renderStatusBadge(ticket.status)}
                        </div>

                        {/* Row 2: Ticket type */}
                        <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100 text-sm">
                          {renderTypeBadgeIcon(ticket.ticketType, "w-4 h-4")}
                          <span className="truncate">{getTicketTypeLabel(ticket.ticketType, isEn)}</span>
                        </div>

                        {/* Row 3: Sender name & source badge */}
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate min-w-0">
                            {ticket.userName || (isEn ? "Beneficiary" : "مستفيد")}
                          </span>
                          {renderRequesterSourceBadge((ticket as any).userRole, (ticket as any).requesterType)}
                        </div>

                        {/* Row 4: Description snippet */}
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-medium pt-0.5 border-t border-slate-100 dark:border-slate-800/80">
                          {ticket.description}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Card className="border-dashed border-2 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                  <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                    <CheckCircle2 className="w-12 h-12 text-slate-300 dark:text-slate-700 mb-3" />
                    <p className="font-bold text-slate-700 dark:text-slate-300">{isEn ? "No incoming support tickets" : "لا توجد تذاكر دعم فني واردة"}</p>
                    <p className="text-sm text-slate-400 mt-1 font-medium">{isEn ? "All caught up! No matching tickets." : "كل شيء على ما يرام! لا توجد طلبات مطابقة."}</p>
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Selected Ticket Conversation Panel (2/3 width) */}
            <div className="lg:col-span-2 space-y-4 min-w-0">
              <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 !leading-normal py-1">
                <MessageSquare className="w-5 h-5 text-slate-550 shrink-0" />
                {isEn ? "Ticket Preview & Reply" : "معاينة التذكرة والرد عليها"}
              </h2>

              {selectedTicketId ? (
                loadingTicketDetails ? (
                  <Card className="animate-pulse h-[65vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl" />
                ) : selectedTicket ? (
                  <Card className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm flex flex-col min-h-[55dvh] lg:min-h-[68vh] bg-white dark:bg-slate-900">
                    {/* Panel Header */}
                    <div className="p-3.5 sm:p-4 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono bg-slate-250 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-500 dark:text-slate-400">#{selectedTicket.id}</span>
                          <span className="font-bold text-slate-900 dark:text-white !leading-normal py-0.5 flex items-center gap-1.5">
                            {renderTypeBadgeIcon(selectedTicket.ticketType, "w-4 h-4")}
                            <span>{getTicketTypeLabel(selectedTicket.ticketType, isEn)}</span>
                          </span>
                          {renderRequesterSourceBadge((selectedTicket as any).userRole, (selectedTicket as any).requesterType)}
                          {renderStatusBadge(selectedTicket.status)}
                        </div>
                        <div className={`text-xs text-slate-500 dark:text-slate-400 font-bold break-words ${isEn ? "text-left" : "text-right"}`}>
                          {isEn ? "Sender: " : "المرسل: "}{selectedTicket.userName} ({selectedTicket.userEmail}) •{" "}
                          {new Date(selectedTicket.createdAt).toLocaleString(isEn ? "en-US" : "ar-SA")}
                        </div>
                      </div>

                      {/* Status select for Admin */}
                      <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-start">
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-bold shrink-0">{isEn ? "Update Status:" : "تحديث الحالة:"}</span>
                        <Select
                          value={selectedTicket.status}
                          onValueChange={handleStatusChange}
                        >
                          <SelectTrigger className={`w-full sm:w-[150px] ${isEn ? "text-left justify-between" : "text-right justify-between flex-row-reverse"} h-10 sm:h-9 rounded-lg border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="text-xs font-semibold">
                            <SelectItem value="pending">{isEn ? "Pending" : "قيد الانتظار"}</SelectItem>
                            <SelectItem value="resolved">{isEn ? "Resolved" : "تم الحل"}</SelectItem>
                            <SelectItem value="needs_clarification">{isEn ? "Needs Clarification" : "تحتاج توضيح"}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Content Scroll Area */}
                    <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 bg-slate-50/20 dark:bg-slate-900/10">
                      <div className="space-y-5 sm:space-y-6">
                        {/* Ticket Description */}
                        <div className={`bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4 ${isEn ? "text-left" : "text-right"}`}>
                          <div className="font-bold text-slate-850 dark:text-slate-200 text-sm border-b border-slate-100 dark:border-slate-850 pb-2 flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0">
                              <User className="w-4 h-4" />
                            </div>
                            <span>{isEn ? "Reported Issue / Suggestion Details:" : "شرح المشكلة / المقترح الوارد:"}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-350 text-sm leading-relaxed whitespace-pre-wrap font-medium break-words [word-break:break-word]">
                            {selectedTicket.description}
                          </p>

                          {/* Attachments */}
                          {getSafeAttachments(selectedTicket.attachments).length > 0 && (
                            <div className="pt-4 border-t border-slate-100 dark:border-slate-850">
                              <span className="text-xs font-bold text-slate-400 dark:text-slate-500 block mb-2.5 flex items-center gap-1.5">
                                <Paperclip className="w-3.5 h-3.5" />
                                {isEn ? `Attached Files (${getSafeAttachments(selectedTicket.attachments).length})` : `الملفات المرفقة (${getSafeAttachments(selectedTicket.attachments).length})`}
                              </span>
                              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                                {getSafeAttachments(selectedTicket.attachments).map((url, index) => (
                                  <button
                                    key={index}
                                    type="button"
                                    onClick={() => handleViewAttachment(url)}
                                    className="block border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden hover:opacity-90 transition-opacity bg-white dark:bg-slate-955 aspect-square shadow-2xs hover:shadow-xs w-full text-right p-0 focus:outline-none"
                                  >
                                    {renderFileThumbnail(url, isEn)}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="relative flex items-center justify-center my-6">
                          <Separator className="w-full" />
                          <span className="absolute bg-slate-50 dark:bg-slate-900 px-3 text-[10px] font-bold text-slate-400 tracking-wider">
                            {isEn ? "Messages & Replies" : "المراسلات والردود"}
                          </span>
                        </div>

                        {/* Chat / Replies Section */}
                        <div className="space-y-4">
                          {getSafeReplies(selectedTicket.replies).length > 0 ? (
                            <div className="space-y-4">
                              {getSafeReplies(selectedTicket.replies).map((reply) => {
                                const isMe = reply.senderId === user?.id;
                                return (
                                  <div
                                    key={reply.id}
                                    className={`flex gap-2.5 sm:gap-3 max-w-[92%] sm:max-w-[85%] ${
                                      isMe
                                        ? (isEn ? "ml-auto flex-row-reverse" : "mr-auto flex-row-reverse")
                                        : (isEn ? "mr-auto" : "ml-auto")
                                    }`}
                                  >
                                    <div className="w-8 h-8 rounded-xl bg-slate-200 dark:bg-slate-800 border border-slate-350 dark:border-slate-705 flex items-center justify-center shrink-0">
                                      <User className="w-4 h-4 text-slate-600 dark:text-slate-405" />
                                    </div>
                                    <div className="space-y-1 min-w-0">
                                      <div
                                        className={`rounded-2xl p-3 sm:p-4 text-sm leading-relaxed shadow-2xs ${
                                          isMe
                                            ? (isEn ? "bg-primary text-primary-foreground rounded-tl-none" : "bg-primary text-primary-foreground rounded-tr-none")
                                            : (isEn ? "bg-white dark:bg-slate-955 text-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-slate-800/60 rounded-tr-none" : "bg-white dark:bg-slate-955 text-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-slate-800/60 rounded-tl-none")
                                        }`}
                                      >
                                        <p className="whitespace-pre-wrap font-medium break-words [word-break:break-word]">{reply.message}</p>
                                        {getSafeAttachments((reply as any).attachments).length > 0 && (
                                          <div className={`mt-3 pt-2.5 border-t ${isMe ? 'border-white/20' : 'border-slate-100 dark:border-slate-800'} grid grid-cols-2 gap-1.5 w-full max-w-[220px]`}>
                                            {getSafeAttachments((reply as any).attachments).map((url, index) => (
                                              <button
                                                key={index}
                                                type="button"
                                                onClick={() => handleViewAttachment(url)}
                                                className="block border border-slate-200/50 dark:border-slate-800/50 rounded-lg overflow-hidden hover:opacity-90 bg-white dark:bg-slate-900 aspect-square shadow-3xs w-full text-right p-0 focus:outline-none"
                                              >
                                                {renderFileThumbnail(url, isEn)}
                                              </button>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                      <span className={`text-[9px] font-bold block ${isMe ? (isEn ? "text-right" : "text-left") : (isEn ? "text-left" : "text-right")} text-slate-400`}>
                                        {reply.senderName} • {new Date(reply.createdAt).toLocaleTimeString(isEn ? "en-US" : "ar-SA", { hour: "numeric", minute: "2-digit" })}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="text-center text-xs text-slate-400 dark:text-slate-550 py-10">
                              {isEn ? "No replies on this ticket yet. You can write the first reply in the field below." : "لا توجد ردود على هذه التذكرة بعد. يمكنك كتابة أول رد في الحقل أدناه."}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col shrink-0">
                      {/* Attached files preview list */}
                      {replyAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 p-3 bg-slate-100/50 dark:bg-slate-950/50 border-b border-slate-150 dark:border-slate-850">
                          {replyAttachments.map((url, idx) => (
                            <div key={idx} className="relative group w-14 h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
                              {renderFileThumbnail(url, isEn)}
                              <button
                                type="button"
                                onClick={() => setReplyAttachments(prev => prev.filter((_, i) => i !== idx))}
                                className="absolute top-0 right-0 bg-red-650 hover:bg-red-700 text-white rounded-bl-lg p-1 transition-all"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <form onSubmit={handleSendReply} className="p-4 flex items-center gap-3">
                        <input
                          type="file"
                          id="admin-reply-file-input"
                          accept="image/*,.heic,.heif,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                          className="hidden"
                          onChange={handleReplyFileChange}
                          disabled={replyUploading}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => document.getElementById("admin-reply-file-input")?.click()}
                          disabled={replyUploading}
                          className="h-11 w-11 shrink-0 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-800 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-850"
                        >
                          {replyUploading ? (
                            <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          ) : (
                            <Paperclip className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                          )}
                        </Button>

                        <Input
                          value={replyMessage}
                          onChange={(e) => setReplyMessage(e.target.value)}
                          placeholder={isEn ? "Write your reply here to send to the user..." : "اكتب ردك هنا وسيجري إرساله للمستفيد..."}
                          className={`flex-grow bg-white dark:bg-slate-900 ${isEn ? "text-left pl-4" : "text-right pr-4"} h-11 rounded-xl border-slate-200 dark:border-slate-800 text-sm max-md:text-base`}
                          required={replyAttachments.length === 0}
                        />
                        <Button type="submit" size="icon" className="h-11 w-11 shrink-0 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm hover:shadow-md" disabled={addReplyMutation.isPending || replyUploading}>
                          {addReplyMutation.isPending ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Send className={`w-4 h-4 transform ${isEn ? "" : "rotate-180"}`} />
                          )}
                        </Button>
                      </form>
                    </div>
                  </Card>
                ) : null
              ) : (
                <Card className="border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 rounded-2xl min-h-[450px] flex flex-col items-center justify-center text-center p-6 shadow-inner">
                  <MessageSquare className="w-12 h-12 text-slate-300 dark:text-slate-700 mb-3" />
                  <p className="font-bold text-slate-700 dark:text-slate-300">{isEn ? "No Ticket Selected" : "لم يتم تحديد تذكرة"}</p>
                  <p className="text-sm text-slate-400 mt-1 max-w-sm font-medium">
                    {isEn ? "Please select a ticket from the sidebar to preview its details and send replies." : "الرجاء اختيار إحدى التذاكر من القائمة الجانبية لمعاينة تفاصيلها، وقراءة المراسلات، وإرسال الردود."}
                  </p>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      {/* نافذة معاينة الصور والفيديوهات والمرفقات */}
      <AttachmentPreviewModal
        previewDoc={previewDoc}
        onClose={() => setPreviewDoc(null)}
        isEn={isEn}
      />

      </div>
    </DashboardLayout>
  );
}
