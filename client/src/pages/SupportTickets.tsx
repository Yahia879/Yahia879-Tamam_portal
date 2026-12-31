import React, { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import {
  AttachmentPreviewModal,
  CreateTicketDialog,
  RequesterSupportView,
  SupportInboxWorkspace,
  getRequesterType,
  useSupportTicketUploads,
  type FaqEntry,
  type SupportRequesterFilter,
  type SupportTicketStatus,
  type SupportTicketType,
} from "@/features/support-tickets";
import { trpc } from "@/lib/trpc";

export default function SupportTickets() {
  const { user } = useAuth();
  const utils = trpc.useUtils();

  const isQuickResponse =
    user?.role === "quick_response" ||
    ((user as any)?.customRoleNameAr || "").includes("استجابة") ||
    ((user as any)?.customRoleNameEn || "")
      .toLowerCase()
      .includes("quick_response");

  const [quickResponseLang, setQuickResponseLang] = useState<"ar" | "en">(
    () => (localStorage.getItem("quick-response-lang") as "ar" | "en") || "ar"
  );

  const isEn = isQuickResponse && quickResponseLang === "en";

  useEffect(() => {
    const handleStorageChange = () => {
      const stored = localStorage.getItem("quick-response-lang") as "ar" | "en";
      if (stored === "ar" || stored === "en") {
        setQuickResponseLang(stored);
      }
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  const isServiceRequester = user?.role === "service_requester";
  const userPermissions = (user as any)?.permissions ?? [];
  const hasCreate =
    userPermissions.includes("Create_Ticket") || userPermissions.includes("*");
  const hasView =
    userPermissions.includes("View_Tickets") || userPermissions.includes("*");

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [presetType, setPresetType] =
    useState<SupportTicketType>("technical_issue");
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const idParam = Number(params.get("ticketId"));
    return Number.isInteger(idParam) && idParam > 0 ? idParam : null;
  });
  const [replyMessage, setReplyMessage] = useState("");
  const [previewDoc, setPreviewDoc] = useState<{
    url: string;
    title: string;
  } | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [requesterFilter, setRequesterFilter] =
    useState<SupportRequesterFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const replyUploads = useSupportTicketUploads(isEn);

  const { data: myTickets, isLoading: loadingMyTickets } =
    trpc.supportTickets.getMyTickets.useQuery(undefined, {
      enabled: !isServiceRequester && hasCreate && !hasView,
      refetchInterval: 15000,
    });

  const { data: allTickets, isLoading: loadingAllTickets } =
    trpc.supportTickets.getAllTickets.useQuery(undefined, {
      enabled: hasView,
      refetchInterval: 15000,
    });

  const { data: selectedTicket, isLoading: loadingTicketDetails } =
    trpc.supportTickets.getTicketById.useQuery(
      { id: selectedTicketId || 0 },
      {
        enabled: !!selectedTicketId && !isServiceRequester,
        refetchInterval: 15000,
      }
    );

  const createTicketMutation = trpc.supportTickets.createTicket.useMutation({
    onSuccess: () => {
      toast.success(
        isEn
          ? "Support ticket submitted successfully."
          : "تم تقديم تذكرة الدعم الفني بنجاح."
      );
      setIsCreateOpen(false);
      utils.supportTickets.getMyTickets.invalidate();
      if (hasView) utils.supportTickets.getAllTickets.invalidate();
    },
    onError: err => {
      toast.error(
        err.message || (isEn ? "Failed to create ticket" : "فشل إنشاء التذكرة")
      );
    },
  });

  const addReplyMutation = trpc.supportTickets.addReply.useMutation({
    onSuccess: () => {
      setReplyMessage("");
      replyUploads.clearAttachments();
      utils.supportTickets.getTicketById.invalidate({
        id: selectedTicketId || 0,
      });
      utils.supportTickets.getAllTickets.invalidate();
      utils.supportTickets.getMyTickets.invalidate();
      toast.success(isEn ? "Reply sent" : "تم إرسال الرد");
    },
    onError: err => {
      toast.error(
        err.message || (isEn ? "Failed to send reply" : "فشل إرسال الرد")
      );
    },
  });

  const updateStatusMutation = trpc.supportTickets.updateStatus.useMutation({
    onSuccess: () => {
      toast.success(
        isEn
          ? "Ticket status updated successfully."
          : "تم تحديث حالة التذكرة بنجاح."
      );
      utils.supportTickets.getTicketById.invalidate({
        id: selectedTicketId || 0,
      });
      utils.supportTickets.getAllTickets.invalidate();
    },
    onError: err => {
      toast.error(
        err.message || (isEn ? "Failed to update status" : "فشل تحديث الحالة")
      );
    },
  });

  const cleanupMutation = trpc.supportTickets.cleanupReplies.useMutation({
    onSuccess: data => {
      if (data.fixedCount > 0) {
        utils.supportTickets.getAllTickets.invalidate();
        utils.supportTickets.getMyTickets.invalidate();
        if (selectedTicketId) {
          utils.supportTickets.getTicketById.invalidate({
            id: selectedTicketId,
          });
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

  const handleOpenCreate = (type?: SupportTicketType) => {
    if (type) setPresetType(type);
    setIsCreateOpen(true);
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicketId) return;
    if (!replyMessage.trim() && replyUploads.attachments.length === 0) return;

    addReplyMutation.mutate({
      ticketId: selectedTicketId,
      message:
        replyMessage.trim() ||
        (isEn ? "File/document attached" : "تم إرفاق ملف/مستند"),
      attachments: replyUploads.attachments,
      createdAt: new Date(),
    });
  };

  const handleStatusChange = (status: SupportTicketStatus) => {
    if (!selectedTicketId) return;
    updateStatusMutation.mutate({ ticketId: selectedTicketId, status });
  };

  const handleViewAttachment = (url: string) => {
    if (!url) return;
    const filename = decodeURIComponent(url.split("/").pop() || "مرفق");
    setPreviewDoc({ url, title: filename });
  };

  const sourceTickets = hasView ? allTickets || [] : myTickets || [];
  const totalCount = sourceTickets.length;
  const pendingCount = sourceTickets.filter(t => t.status === "pending").length;
  const resolvedCount = sourceTickets.filter(
    t => t.status === "resolved"
  ).length;
  const clarificationCount = sourceTickets.filter(
    t => t.status === "needs_clarification"
  ).length;

  const staffCount = useMemo(
    () =>
      (allTickets || []).filter(
        t =>
          getRequesterType((t as any).userRole, (t as any).requesterType) ===
          "staff"
      ).length,
    [allTickets]
  );

  const beneficiaryCount = useMemo(
    () =>
      (allTickets || []).filter(
        t =>
          getRequesterType((t as any).userRole, (t as any).requesterType) ===
          "service_requester"
      ).length,
    [allTickets]
  );

  const filteredTickets = useMemo(() => {
    return sourceTickets.filter(ticket => {
      if (hasView) {
        const ticketSource = getRequesterType(
          (ticket as any).userRole,
          (ticket as any).requesterType
        );
        if (requesterFilter !== "all" && ticketSource !== requesterFilter) {
          return false;
        }
      }
      if (statusFilter !== "all" && ticket.status !== statusFilter) {
        return false;
      }
      if (typeFilter !== "all" && ticket.ticketType !== typeFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchId = ticket.id.toString().includes(q);
        const matchUser = ((ticket as any).userName || "")
          .toLowerCase()
          .includes(q);
        const matchDesc = ticket.description.toLowerCase().includes(q);
        return matchId || matchUser || matchDesc;
      }
      return true;
    });
  }, [
    sourceTickets,
    hasView,
    requesterFilter,
    statusFilter,
    typeFilter,
    searchQuery,
  ]);

  const hasActiveFilters =
    statusFilter !== "all" ||
    typeFilter !== "all" ||
    (hasView && requesterFilter !== "all") ||
    Boolean(searchQuery.trim());

  const resetFilters = () => {
    setStatusFilter("all");
    setTypeFilter("all");
    setRequesterFilter("all");
    setSearchQuery("");
  };

  const faqItems: FaqEntry[] = isEn
    ? [
        {
          q: "How can I submit a new technical support ticket?",
          a: "Click 'New Ticket', choose the ticket type (technical issue, improvements, or suggestion), write the details, and attach files if needed.",
        },
        {
          q: "How do I distinguish staff tickets from beneficiary tickets?",
          a: "Use the top segmented switcher (All / Staff / Clients). Staff show in royal blue and beneficiaries in emerald green.",
        },
        {
          q: "What do the different ticket statuses mean?",
          a: "Pending means under review, Clarification means more info is requested, and Resolved means the request is completed.",
        },
      ]
    : [
        {
          q: "كيف أميّز بين تذاكر الموظفين وتذاكر المستفيدين؟",
          a: "من الشريط العلوي داخل صندوق التذاكر يمكنك التبديل بين (الكل / الموظفين / المستفيدين). تظهر تذاكر الموظفين بالأزرق الملكي وتذاكر المستفيدين بالأخضر الزمردي.",
        },
        {
          q: "كيف أستخدم الردود السريعة؟",
          a: "أعلى صندوق الكتابة تظهر أزرار جاهزة للردود الشائعة؛ بالضغط عليها يُعبّأ النص فوراً ويمكنك تعديله ثم الإرسال.",
        },
        {
          q: "ماذا تعني حالات التذكرة المختلفة؟",
          a: "(قيد الانتظار) تحت المراجعة، (تحتاج توضيح) بانتظار معلومات إضافية من المرسل، و(تم الحل) تمت معالجة التذكرة مع إرسال إشعار تلقائي.",
        },
      ];

  if (!user) {
    return (
      <DashboardLayout tabletNavigation>
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6">
          <Loader2 className="w-10 h-10 animate-spin text-[#078091] mb-3" />
          <p className="text-muted-foreground font-bold text-sm">
            {isEn
              ? "Loading and verifying data..."
              : "جاري تحميل البيانات والتحقق منها..."}
          </p>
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
          <ShieldAlert className="w-14 h-14 text-destructive mb-3" />
          <h2 className="text-xl font-black text-foreground mb-1.5">
            {isEn ? "Access Denied" : "غير مصرح لك بالوصول"}
          </h2>
          <p className="text-muted-foreground font-semibold text-sm">
            {isEn
              ? "You do not have permission to view or create support tickets."
              : "ليس لديك صلاحية لعرض أو تقديم تذاكر الدعم الفني."}
          </p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout tabletNavigation>
      <div className="w-full max-w-[1440px] mx-auto px-3 sm:px-5 py-2 md:py-3">
        <SupportInboxWorkspace
          title={
            hasView
              ? isEn
                ? "Support Inbox"
                : "صندوق الدعم الفني"
              : isEn
                ? "My Support Tickets"
                : "تذاكر الدعم الفني"
          }
          subtitle={
            hasView
              ? isEn
                ? "Unified inbox for staff and beneficiary support requests."
                : "واجهة موحّدة لمتابعة تذاكر الموظفين وطالبي الخدمة والرد عليها بسرعة."
              : isEn
                ? "Submit issues, improvements, or suggestions and follow replies."
                : "ارفع مشكلة فنية أو تحسين أو مقترح وتابع الردود وتحديثات الحالة."
          }
          tickets={filteredTickets}
          isLoadingList={hasView ? loadingAllTickets : loadingMyTickets}
          totalCount={totalCount}
          pendingCount={pendingCount}
          resolvedCount={resolvedCount}
          clarificationCount={clarificationCount}
          staffCount={staffCount}
          beneficiaryCount={beneficiaryCount}
          selectedTicketId={selectedTicketId}
          onSelectTicket={setSelectedTicketId}
          selectedTicket={selectedTicket}
          isLoadingDetail={loadingTicketDetails}
          currentUserId={user?.id}
          isAdmin={hasView}
          canCreate={hasCreate}
          onOpenCreate={handleOpenCreate}
          onStatusChange={hasView ? handleStatusChange : undefined}
          isUpdatingStatus={updateStatusMutation.isPending}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          typeFilter={typeFilter}
          onTypeFilterChange={setTypeFilter}
          requesterFilter={requesterFilter}
          onRequesterFilterChange={setRequesterFilter}
          onResetFilters={resetFilters}
          hasActiveFilters={hasActiveFilters}
          replyMessage={replyMessage}
          onReplyMessageChange={setReplyMessage}
          replyAttachments={replyUploads.attachments}
          onReplyFileChange={replyUploads.handleFileChange}
          onReplyPaste={replyUploads.handlePaste}
          onRemoveReplyAttachment={replyUploads.removeAttachment}
          replyUploading={replyUploads.uploading}
          onSendReply={handleSendReply}
          isSendingReply={addReplyMutation.isPending}
          onPreviewAttachment={handleViewAttachment}
          replyInputId={
            hasView ? "admin-reply-file-input" : "staff-reply-file-input"
          }
          faqItems={faqItems}
          isEn={isEn}
        />

        {hasCreate && (
          <CreateTicketDialog
            open={isCreateOpen}
            onOpenChange={setIsCreateOpen}
            initialType={presetType}
            onSubmit={payload => createTicketMutation.mutate(payload)}
            isSubmitting={createTicketMutation.isPending}
            isEn={isEn}
            inputId="staff-support-file-input"
          />
        )}

        <AttachmentPreviewModal
          previewDoc={previewDoc}
          onClose={() => setPreviewDoc(null)}
          isEn={isEn}
        />
      </div>
    </DashboardLayout>
  );
}
