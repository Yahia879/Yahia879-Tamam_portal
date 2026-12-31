import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import BeneficiaryLayout from "@/components/BeneficiaryLayout";
import { trpc } from "@/lib/trpc";
import { useSupportTicketUploads } from "../hooks/useSupportTicketUploads";
import type { SupportTicketType } from "../utils/ticketHelpers";
import { AttachmentPreviewModal } from "./AttachmentPreviewModal";
import { CreateTicketDialog } from "./CreateTicketDialog";
import type { FaqEntry } from "./SupportFaqSheet";
import { SupportInboxWorkspace } from "./SupportInboxWorkspace";

const REQUESTER_FAQS: FaqEntry[] = [
  {
    q: "كيف يمكنني تقديم تذكرة دعم فني جديدة؟",
    a: "اضغط على زر 'تذكرة جديدة' في أعلى الصفحة، ثم اختر نوع التذكرة (مشكلة فنية أو تحسينات أو مقترح)، واكتب التفاصيل وأرفق ملفاً أو صورة أو فيديو عند الحاجة.",
  },
  {
    q: "هل تظهر تذاكري للمستخدمين الآخرين؟",
    a: "لا، تظهر لك التذاكر التي قمت بإنشائها فقط، ولا يمكن لأي طالب خدمة آخر الاطلاع عليها أو الرد عليها.",
  },
  {
    q: "كيف أعرف عند الرد على تذكرتي أو تغيير حالتها؟",
    a: "سيصلك إشعار مباشر داخل البوابة فور قيام فريق الدعم الفني بالرد على تذكرتك أو تغيير حالتها، ويمكنك الضغط على الإشعار لفتح التذكرة مباشرة.",
  },
  {
    q: "ماذا تعني الحالات المختلفة للتذكرة؟",
    a: "(قيد الانتظار) تعني أن التذكرة تحت المراجعة، (تحتاج توضيح) تعني أن فريق الدعم يحتاج معلومات إضافية منك، و(تم الحل) تعني أنه تمت معالجة الطلب.",
  },
];

export function RequesterSupportView() {
  const { user } = useAuth();
  const utils = trpc.useUtils();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [presetType, setPresetType] =
    useState<SupportTicketType>("technical_issue");
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const idParam = Number(params.get("ticketId"));
    return Number.isInteger(idParam) && idParam > 0 ? idParam : null;
  });
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [replyMessage, setReplyMessage] = useState("");
  const [previewDoc, setPreviewDoc] = useState<{
    url: string;
    title: string;
  } | null>(null);

  const replyUploads = useSupportTicketUploads(false);

  const { data: myTickets, isLoading: loadingMyTickets } =
    trpc.supportTickets.getMyTickets.useQuery(undefined, {
      refetchInterval: 15000,
    });

  const {
    data: selectedTicket,
    isLoading: loadingTicketDetails,
    error: selectedTicketError,
  } = trpc.supportTickets.getTicketById.useQuery(
    { id: selectedTicketId || 0 },
    {
      enabled: !!selectedTicketId,
      refetchInterval: 15000,
      retry: false,
    }
  );

  useEffect(() => {
    if (selectedTicketError) {
      toast.error(selectedTicketError.message || "تعذر فتح هذه التذكرة");
      setSelectedTicketId(null);
    }
  }, [selectedTicketError]);

  const createTicketMutation = trpc.supportTickets.createTicket.useMutation({
    onSuccess: () => {
      toast.success("تم إرسال تذكرة الدعم الفني بنجاح.");
      setIsCreateOpen(false);
      utils.supportTickets.getMyTickets.invalidate();
    },
    onError: err => {
      toast.error(err.message || "فشل إنشاء التذكرة");
    },
  });

  const addReplyMutation = trpc.supportTickets.addReply.useMutation({
    onSuccess: () => {
      setReplyMessage("");
      replyUploads.clearAttachments();
      utils.supportTickets.getTicketById.invalidate({
        id: selectedTicketId || 0,
      });
      utils.supportTickets.getMyTickets.invalidate();
      toast.success("تم إرسال ردك بنجاح");
    },
    onError: err => {
      toast.error(err.message || "فشل إرسال الرد");
    },
  });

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
      message: replyMessage.trim() || "تم إرفاق ملف/مستند",
      attachments: replyUploads.attachments,
      createdAt: new Date(),
    });
  };

  const handleViewAttachment = (url: string) => {
    if (!url) return;
    const filename = decodeURIComponent(url.split("/").pop() || "مرفق");
    setPreviewDoc({ url, title: filename });
  };

  const allMyTickets = myTickets || [];
  const totalCount = allMyTickets.length;
  const pendingCount = allMyTickets.filter(t => t.status === "pending").length;
  const resolvedCount = allMyTickets.filter(
    t => t.status === "resolved"
  ).length;
  const clarificationCount = allMyTickets.filter(
    t => t.status === "needs_clarification"
  ).length;

  const filteredTickets = useMemo(() => {
    return allMyTickets.filter(ticket => {
      if (statusFilter !== "all" && ticket.status !== statusFilter) {
        return false;
      }
      if (typeFilter !== "all" && ticket.ticketType !== typeFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          ticket.id.toString().includes(q) ||
          ticket.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allMyTickets, statusFilter, typeFilter, searchQuery]);

  const hasActiveFilters =
    statusFilter !== "all" || typeFilter !== "all" || Boolean(searchQuery.trim());

  const resetFilters = () => {
    setStatusFilter("all");
    setTypeFilter("all");
    setSearchQuery("");
  };

  return (
    <BeneficiaryLayout activeTab="support">
      <SupportInboxWorkspace
        title="تذاكر الدعم الفني"
        subtitle="ارفع مشكلة فنية أو تحسين أو مقترح وتابع حالة تذاكرك والردود مباشرة."
        tickets={filteredTickets}
        isLoadingList={loadingMyTickets}
        totalCount={totalCount}
        pendingCount={pendingCount}
        resolvedCount={resolvedCount}
        clarificationCount={clarificationCount}
        selectedTicketId={selectedTicketId}
        onSelectTicket={setSelectedTicketId}
        selectedTicket={selectedTicket}
        isLoadingDetail={loadingTicketDetails}
        currentUserId={user?.id}
        isAdmin={false}
        showStats={false}
        showProgressStrip={false}
        showFaq={true}
        canCreate={true}
        onOpenCreate={handleOpenCreate}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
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
        replyInputId="requester-reply-file-input"
        faqItems={REQUESTER_FAQS}
      />

      <CreateTicketDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        initialType={presetType}
        onSubmit={payload => createTicketMutation.mutate(payload)}
        isSubmitting={createTicketMutation.isPending}
        inputId="requester-support-file-input"
      />

      <AttachmentPreviewModal
        previewDoc={previewDoc}
        onClose={() => setPreviewDoc(null)}
      />
    </BeneficiaryLayout>
  );
}
