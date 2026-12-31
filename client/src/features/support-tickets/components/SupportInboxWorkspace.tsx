import React, { useEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  HelpCircle,
  LifeBuoy,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Send,
  X,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  formatRelativeDate,
  getSafeAttachments,
  getSafeReplies,
  getTicketTypeLabel,
  SUPPORT_FILE_ACCEPT,
  type SupportRequesterFilter,
  type SupportTicketStatus,
  type SupportTicketType,
} from "../utils/ticketHelpers";
import { FileThumbnail } from "./FileThumbnail";
import type { SupportTicketDetailData } from "./SupportConversationPanel";
import type { FaqEntry } from "./SupportFaqSheet";
import { SupportStatsBar } from "./SupportStatsBar";
import {
  SenderAvatar,
  SenderIdentityBadge,
  TicketStatusBadge,
  TicketTypePill,
} from "./SupportTicketBadges";
import type { SupportTicketCardData } from "./SupportTicketCard";
import { SupportTicketRow } from "./SupportTicketRow";

interface SupportInboxWorkspaceProps {
  title: string;
  subtitle: string;
  tickets: SupportTicketCardData[];
  isLoadingList: boolean;
  totalCount: number;
  pendingCount: number;
  resolvedCount: number;
  clarificationCount: number;
  staffCount?: number;
  beneficiaryCount?: number;
  selectedTicketId: number | null;
  onSelectTicket: (id: number | null) => void;
  selectedTicket: SupportTicketDetailData | null | undefined;
  isLoadingDetail: boolean;
  currentUserId?: number;
  isAdmin?: boolean;
  showStats?: boolean;
  showProgressStrip?: boolean;
  showFaq?: boolean;
  canCreate?: boolean;
  onOpenCreate?: (presetType?: SupportTicketType) => void;
  onStatusChange?: (status: SupportTicketStatus) => void;
  isUpdatingStatus?: boolean;
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  typeFilter: string;
  onTypeFilterChange: (val: string) => void;
  requesterFilter?: SupportRequesterFilter;
  onRequesterFilterChange?: (val: SupportRequesterFilter) => void;
  onResetFilters: () => void;
  hasActiveFilters: boolean;
  replyMessage: string;
  onReplyMessageChange: (val: string) => void;
  replyAttachments: string[];
  onReplyFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onReplyPaste?: (e: React.ClipboardEvent) => void;
  onRemoveReplyAttachment: (index: number) => void;
  replyUploading: boolean;
  onSendReply: (e: React.FormEvent) => void;
  isSendingReply: boolean;
  onPreviewAttachment: (url: string) => void;
  replyInputId: string;
  faqItems: FaqEntry[];
  isEn?: boolean;
}

function TicketProgressStrip({
  status,
  isEn = false,
}: {
  status: string;
  isEn?: boolean;
}) {
  const isClarification = status === "needs_clarification";
  const isResolved = status === "resolved";

  const steps: Array<{
    label: string;
    done?: boolean;
    active?: boolean;
    warn?: boolean;
  }> = isClarification
    ? [
        { label: isEn ? "Submitted" : "تم الاستلام", done: true },
        { label: isEn ? "Needs Your Reply" : "بانتظار توضيحك", active: true, warn: true },
        { label: isEn ? "Resolved" : "تم الحل", done: false },
      ]
    : [
        { label: isEn ? "Submitted" : "تم الاستلام", done: true },
        {
          label: isEn ? "Under Review" : "قيد المراجعة",
          done: isResolved,
          active: !isResolved,
        },
        { label: isEn ? "Resolved" : "تم الحل", done: isResolved, active: isResolved },
      ];

  return (
    <div className="px-5 py-2.5 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800/80 flex items-center gap-2 shrink-0">
      {steps.map((step, idx) => (
        <React.Fragment key={step.label}>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                step.done
                  ? "bg-emerald-500 text-white"
                  : step.warn
                    ? "bg-amber-500 text-white"
                    : step.active
                      ? "bg-[#078091] text-white"
                      : "bg-slate-200 dark:bg-slate-700 text-slate-500"
              }`}
            >
              {step.done ? <Check className="w-2.5 h-2.5" /> : idx + 1}
            </span>
            <span
              className={`text-[11px] font-bold ${
                step.warn
                  ? "text-amber-700 dark:text-amber-300"
                  : step.done || step.active
                    ? "text-slate-800 dark:text-slate-100"
                    : "text-muted-foreground"
              }`}
            >
              {step.label}
            </span>
          </div>
          {idx < steps.length - 1 && (
            <div
              className={`flex-1 h-[2px] rounded-full ${
                step.done
                  ? "bg-emerald-400"
                  : "bg-slate-200 dark:bg-slate-800"
              }`}
            />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

export function SupportInboxWorkspace({
  title,
  subtitle,
  tickets,
  isLoadingList,
  totalCount,
  pendingCount,
  resolvedCount,
  clarificationCount,
  staffCount = 0,
  beneficiaryCount = 0,
  selectedTicketId,
  onSelectTicket,
  selectedTicket,
  isLoadingDetail,
  currentUserId,
  isAdmin = false,
  showStats = isAdmin,
  showProgressStrip = false,
  showFaq = !isAdmin,
  canCreate = false,
  onOpenCreate,
  onStatusChange,
  isUpdatingStatus = false,
  searchQuery,
  onSearchQueryChange,
  statusFilter,
  onStatusFilterChange,
  typeFilter,
  onTypeFilterChange,
  requesterFilter = "all",
  onRequesterFilterChange,
  onResetFilters,
  hasActiveFilters,
  replyMessage,
  onReplyMessageChange,
  replyAttachments,
  onReplyFileChange,
  onReplyPaste,
  onRemoveReplyAttachment,
  replyUploading,
  onSendReply,
  isSendingReply,
  onPreviewAttachment,
  replyInputId,
  faqItems,
  isEn = false,
}: SupportInboxWorkspaceProps) {
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const replyList = getSafeReplies(selectedTicket?.replies);
  const ticketAttachments = getSafeAttachments(selectedTicket?.attachments);

  // Auto-select first ticket on desktop
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.innerWidth >= 1024 &&
      !selectedTicketId &&
      tickets.length > 0 &&
      !isLoadingList
    ) {
      onSelectTicket(tickets[0].id);
    }
  }, [tickets, selectedTicketId, isLoadingList, onSelectTicket]);

  // Auto-scroll to latest message
  useEffect(() => {
    if (!selectedTicket || !messagesEndRef.current) return;
    messagesEndRef.current.scrollIntoView({ behavior: "auto", block: "end" });
  }, [selectedTicket?.id, replyList.length]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (replyMessage.trim() || replyAttachments.length > 0) {
        onSendReply(e as unknown as React.FormEvent);
      }
    }
  };

  return (
    <div
      className={`w-full min-w-0 space-y-4 sm:space-y-5 ${
        isEn ? "text-left" : "text-right"
      }`}
      dir={isEn ? "ltr" : "rtl"}
    >
      {/* 1. Compact Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5 min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-50 leading-tight">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground font-medium">
            {subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {showFaq && faqItems.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                document
                  .getElementById("support-faq-section")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
              className="h-10 rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-[#078091]/40 hover:text-[#078091] gap-2 font-semibold text-xs sm:text-sm cursor-pointer shrink-0"
            >
              <HelpCircle className="w-4 h-4" />
              <span className="hidden sm:inline">
                {isEn ? "FAQ" : "الأسئلة الشائعة"}
              </span>
            </Button>
          )}
          {canCreate && onOpenCreate && (
            <Button
              type="button"
              onClick={() => onOpenCreate("technical_issue")}
              className="h-10 rounded-xl bg-[#078091] hover:bg-[#066d7c] text-white font-bold px-5 gap-2 shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isEn ? "New Ticket" : "تذكرة جديدة"}</span>
            </Button>
          )}
        </div>
      </div>

      {/* 2. Top Stat Cards (Admin only — single place to filter by Status) */}
      {showStats && (
        <SupportStatsBar
          total={totalCount}
          pending={pendingCount}
          resolved={resolvedCount}
          needsClarification={clarificationCount}
          activeStatus={statusFilter}
          onSelectStatus={onStatusFilterChange}
          isEn={isEn}
          totalLabel={
            isAdmin
              ? isEn
                ? "All Tickets"
                : "جميع التذاكر"
              : isEn
                ? "My Tickets"
                : "إجمالي تذاكري"
          }
        />
      )}

      {/* 3. Main Workspace (Empty welcome for first-time user, or 2/3-zone Helpdesk) */}
      {!isLoadingList && totalCount === 0 && !isAdmin ? (
        <div className="rounded-2xl border border-dashed border-2 border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-16 px-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#078091]/10 text-[#078091] flex items-center justify-center mx-auto">
            <LifeBuoy className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              لا توجد لديك تذاكر بعد
            </h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
              إذا واجهت أي مشكلة فنية أو لديك تحسين أو مقترح، أنشئ تذكرتك الأولى وسنتابعها معك مباشرة.
            </p>
          </div>
          {canCreate && onOpenCreate && (
            <Button
              type="button"
              onClick={() => onOpenCreate("technical_issue")}
              className="rounded-xl bg-[#078091] hover:bg-[#066d7c] text-white font-bold px-6 gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              إنشاء تذكرتك الأولى
            </Button>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden flex flex-col lg:flex-row lg:h-[calc(100dvh-260px)] lg:min-h-[540px] lg:max-h-[760px]">
          {/* ZONE 1: Ticket Queue (Right in RTL) */}
          <aside
            className={`w-full lg:w-[350px] xl:w-[380px] shrink-0 flex flex-col bg-white dark:bg-slate-900 ${
              isEn ? "lg:border-r" : "lg:border-l"
            } border-slate-200/80 dark:border-slate-800 ${
              selectedTicketId ? "hidden lg:flex" : "flex"
            }`}
          >
            {/* Queue Controls */}
            <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5 shrink-0">
              {isAdmin && onRequesterFilterChange && (
                <div
                  role="group"
                  aria-label={isEn ? "Filter by source" : "تصفية حسب المصدر"}
                  className="grid grid-cols-3 gap-1 bg-slate-100/90 dark:bg-slate-800/70 p-1 rounded-xl"
                >
                  {[
                    {
                      value: "all" as const,
                      label: isEn ? "All" : "الكل",
                      count: totalCount,
                      activeCls:
                        "bg-white dark:bg-slate-900 text-[#078091] dark:text-teal-300 shadow-xs ring-1 ring-[#078091]/20",
                    },
                    {
                      value: "staff" as const,
                      label: isEn ? "Staff" : "الموظفين",
                      count: staffCount,
                      activeCls:
                        "bg-white dark:bg-slate-900 text-[#2C558D] dark:text-blue-300 shadow-xs ring-1 ring-[#2C558D]/20",
                    },
                    {
                      value: "service_requester" as const,
                      label: isEn ? "Clients" : "المستفيدين",
                      count: beneficiaryCount,
                      activeCls:
                        "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs ring-1 ring-emerald-500/25",
                    },
                  ].map(tab => {
                    const active = requesterFilter === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onRequesterFilterChange(tab.value)}
                        className={`inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          active
                            ? tab.activeCls
                            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                        }`}
                      >
                        <span className="truncate">{tab.label}</span>
                        <span className="text-[10px] opacity-70 tabular-nums">
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className={`w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 ${
                      isEn ? "left-2.5" : "right-2.5"
                    }`}
                  />
                  <Input
                    value={searchQuery}
                    onChange={e => onSearchQueryChange(e.target.value)}
                    placeholder={isEn ? "Search..." : "بحث..."}
                    className={`h-8.5 rounded-lg bg-slate-50/80 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800 text-xs ${
                      isEn ? "pl-8 pr-2.5" : "pr-8 pl-2.5"
                    }`}
                  />
                </div>

                <Select value={typeFilter} onValueChange={onTypeFilterChange}>
                  <SelectTrigger className="w-[108px] h-8.5 rounded-lg bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold shrink-0 px-2.5">
                    <SelectValue placeholder={isEn ? "Type" : "النوع"} />
                  </SelectTrigger>
                  <SelectContent className="text-xs font-semibold">
                    <SelectItem value="all">
                      {isEn ? "All Types" : "كل الأنواع"}
                    </SelectItem>
                    <SelectItem value="technical_issue">
                      {isEn ? "Issue" : "مشكلة فنية"}
                    </SelectItem>
                    <SelectItem value="improvement">
                      {isEn ? "Improvement" : "تحسينات"}
                    </SelectItem>
                    <SelectItem value="suggestion">
                      {isEn ? "Suggestion" : "مقترح"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Flat Scannable Queue */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 support-scroller min-h-[260px]">
              {isLoadingList ? (
                <div className="p-3 space-y-2.5">
                  {[1, 2, 3, 4].map(i => (
                    <div
                      key={i}
                      className="h-18 rounded-xl bg-slate-100/80 dark:bg-slate-800/50 animate-pulse"
                    />
                  ))}
                </div>
              ) : tickets.length > 0 ? (
                tickets.map(ticket => (
                  <SupportTicketRow
                    key={ticket.id}
                    ticket={ticket}
                    selected={selectedTicketId === ticket.id}
                    onClick={() => onSelectTicket(ticket.id)}
                    showSender={isAdmin}
                    isEn={isEn}
                  />
                ))
              ) : (
                <div className="flex flex-col items-center justify-center p-8 text-center space-y-3 h-full">
                  <p className="text-xs font-bold text-muted-foreground">
                    {isEn ? "No matching tickets" : "لا توجد تذاكر مطابقة"}
                  </p>
                  {hasActiveFilters && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onResetFilters}
                      className="rounded-lg gap-1.5 cursor-pointer text-xs h-8"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {isEn ? "Reset" : "إعادة ضبط"}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </aside>

          {/* ZONE 2: Conversation Stage (Center) */}
          <section
            className={`flex-1 min-w-0 flex flex-col bg-slate-50/35 dark:bg-slate-950/25 ${
              selectedTicketId ? "flex" : "hidden lg:flex"
            }`}
          >
            {selectedTicketId && isLoadingDetail ? (
              <div className="flex-1 flex items-center justify-center min-h-[420px]">
                <Loader2 className="w-7 h-7 animate-spin text-[#078091]" />
              </div>
            ) : selectedTicket ? (
              <>
                {/* Minimal Conversation Header */}
                <header className="px-4 sm:px-5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => onSelectTicket(null)}
                      className="lg:hidden h-8.5 w-8.5 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0 cursor-pointer"
                      title={isEn ? "Back" : "رجوع"}
                    >
                      {isEn ? (
                        <ArrowLeft className="w-4 h-4" />
                      ) : (
                        <ArrowRight className="w-4 h-4" />
                      )}
                    </Button>

                    <span className="text-xs font-mono font-bold text-muted-foreground bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md tabular-nums shrink-0">
                      #{selectedTicket.id}
                    </span>
                    <TicketTypePill
                      type={selectedTicket.ticketType}
                      isEn={isEn}
                    />
                    {isAdmin && (
                      <>
                        <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                          {selectedTicket.userName ||
                            (isEn ? "User" : "مستخدم")}
                        </span>
                        <SenderIdentityBadge
                          role={selectedTicket.userRole}
                          explicitType={selectedTicket.requesterType}
                          isEn={isEn}
                        />
                      </>
                    )}
                  </div>

                  {/* Status: Interactive selector for Admin, badge for User */}
                  {isAdmin && onStatusChange ? (
                    <div className="shrink-0">
                      <Select
                        value={selectedTicket.status}
                        onValueChange={val =>
                          onStatusChange(val as SupportTicketStatus)
                        }
                        disabled={isUpdatingStatus}
                      >
                        <SelectTrigger className="w-[145px] h-9 rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 text-xs font-bold">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="text-xs font-semibold">
                          <SelectItem value="pending">
                            {isEn ? "Pending" : "قيد الانتظار"}
                          </SelectItem>
                          <SelectItem value="needs_clarification">
                            {isEn ? "Needs Clarification" : "تحتاج توضيح"}
                          </SelectItem>
                          <SelectItem value="resolved">
                            {isEn ? "Resolved" : "تم الحل"}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  ) : !isAdmin ? (
                    <TicketStatusBadge
                      status={selectedTicket.status}
                      isEn={isEn}
                    />
                  ) : null}
                </header>

                {/* Friendly Progress Strip (Beneficiary only) */}
                {showProgressStrip && (
                  <TicketProgressStrip
                    status={selectedTicket.status}
                    isEn={isEn}
                  />
                )}

                {/* Continuous Dialogue Timeline */}
                <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 support-scroller">
                  {/* Opening Message */}
                  <article className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <SenderAvatar
                          name={
                            isAdmin
                              ? selectedTicket.userName
                              : isEn
                                ? "You"
                                : "أنت"
                          }
                          role={selectedTicket.userRole}
                          explicitType={selectedTicket.requesterType}
                          size="sm"
                        />
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                          {isAdmin
                            ? selectedTicket.userName ||
                              (isEn ? "User" : "مستخدم")
                            : isEn
                              ? "Your message"
                              : "تفاصيل طلبك"}
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-muted-foreground shrink-0 tabular-nums">
                        {formatRelativeDate(selectedTicket.createdAt, isEn)}
                      </span>
                    </div>

                    <p className="text-sm text-slate-800 dark:text-slate-100 leading-7 whitespace-pre-wrap font-medium break-words">
                      {selectedTicket.description}
                    </p>

                    {ticketAttachments.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                        {ticketAttachments.map((url, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => onPreviewAttachment(url)}
                            className="block rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hover:border-[#078091] transition-all aspect-square w-full p-0 cursor-pointer bg-slate-50 dark:bg-slate-950"
                          >
                            <FileThumbnail url={url} isEn={isEn} />
                          </button>
                        ))}
                      </div>
                    )}
                  </article>

                  {/* Replies (WhatsApp-style: mine on RIGHT, other side + auto-reply on LEFT) */}
                  <div className="space-y-3">
                    {replyList.map(reply => {
                      const isMe =
                        reply.senderId !== 0 && reply.senderId === currentUserId;
                      const replyFiles = getSafeAttachments(reply.attachments);
                      const alignClass = isMe
                        ? isEn
                          ? "ms-auto"
                          : "me-auto"
                        : isEn
                          ? "me-auto"
                          : "ms-auto";
                      const bubbleCorner = isMe
                        ? "rounded-tr-sm"
                        : "rounded-tl-sm";

                      return (
                        <div
                          key={reply.id}
                          className={`flex max-w-[88%] sm:max-w-[78%] ${alignClass}`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div
                              className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-2xs ${bubbleCorner} ${
                                isMe
                                  ? "bg-[#078091] text-white"
                                  : "bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800"
                              }`}
                            >
                              <p className="whitespace-pre-wrap font-medium break-words">
                                {reply.message}
                              </p>
                              {replyFiles.length > 0 && (
                                <div
                                  className={`mt-2.5 pt-2.5 border-t ${
                                    isMe
                                      ? "border-white/20"
                                      : "border-slate-100 dark:border-slate-800"
                                  } grid grid-cols-2 gap-1.5 min-w-[160px]`}
                                >
                                  {replyFiles.map((url, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => onPreviewAttachment(url)}
                                      className="block rounded-lg overflow-hidden border border-white/20 dark:border-slate-700 hover:opacity-90 aspect-square w-full p-0 cursor-pointer bg-white dark:bg-slate-950"
                                    >
                                      <FileThumbnail url={url} isEn={isEn} />
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            <span
                              className={`text-[10px] font-medium text-muted-foreground block px-1 ${
                                isMe ? "text-right" : "text-left"
                              }`}
                            >
                              {reply.senderName ||
                                (isEn ? "Support Team" : "فريق الدعم الفني")}{" "}
                              •{" "}
                              {new Date(reply.createdAt).toLocaleTimeString(
                                isEn ? "en-US" : "ar-SA",
                                { hour: "numeric", minute: "2-digit" }
                              )}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>
                </div>

                {/* Docked Clean Reply Composer */}
                <div className="p-3 sm:p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200/80 dark:border-slate-800 shrink-0 space-y-2">
                  {replyAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {replyAttachments.map((url, idx) => (
                        <div
                          key={idx}
                          className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50"
                        >
                          <FileThumbnail url={url} isEn={isEn} />
                          <button
                            type="button"
                            onClick={() => onRemoveReplyAttachment(idx)}
                            className="absolute top-0 right-0 bg-rose-600 hover:bg-rose-700 text-white rounded-bl-lg p-1 cursor-pointer"
                            title={isEn ? "Remove" : "إزالة"}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <form onSubmit={onSendReply} className="flex items-end gap-2">
                    <input
                      type="file"
                      id={replyInputId}
                      accept={SUPPORT_FILE_ACCEPT}
                      className="hidden"
                      onChange={onReplyFileChange}
                      disabled={replyUploading}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() =>
                        document.getElementById(replyInputId)?.click()
                      }
                      disabled={replyUploading}
                      className="h-10.5 w-10.5 shrink-0 rounded-xl border-slate-200 dark:border-slate-700 hover:border-[#078091] hover:text-[#078091] cursor-pointer"
                      title={
                        isEn
                          ? "Attach file, image, or video"
                          : "إرفاق ملف أو صورة أو فيديو"
                      }
                    >
                      {replyUploading ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#078091]" />
                      ) : (
                        <Paperclip className="w-4 h-4" />
                      )}
                    </Button>

                    <Textarea
                      value={replyMessage}
                      onChange={e => onReplyMessageChange(e.target.value)}
                      onPaste={onReplyPaste}
                      onKeyDown={handleKeyDown}
                      rows={1}
                      maxLength={5000}
                      placeholder={
                        isEn
                          ? "Write a reply... (Enter to send)"
                          : "اكتب ردك هنا... (Enter للإرسال)"
                      }
                      className={`min-h-[42px] max-h-28 resize-none flex-1 rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 focus-visible:bg-white dark:focus-visible:bg-slate-900 focus-visible:ring-[#078091]/40 text-sm py-2.5 leading-relaxed ${
                        isEn ? "text-left" : "text-right"
                      }`}
                    />

                    <Button
                      type="submit"
                      size="icon"
                      disabled={
                        isSendingReply ||
                        replyUploading ||
                        (!replyMessage.trim() && replyAttachments.length === 0)
                      }
                      className="h-10.5 w-10.5 shrink-0 rounded-xl bg-[#078091] hover:bg-[#066d7c] text-white cursor-pointer disabled:opacity-50"
                      title={isEn ? "Send" : "إرسال"}
                    >
                      {isSendingReply ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send
                          className={`w-4 h-4 ${isEn ? "" : "rotate-180"}`}
                        />
                      )}
                    </Button>
                  </form>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center min-h-[420px] space-y-2">
                <MessageSquare className="w-10 h-10 text-slate-300 dark:text-slate-700" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  {isEn ? "Select a ticket" : "اختر تذكرة لعرض تفاصيلها"}
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* FAQ Section at the bottom (Beneficiaries & Staff) */}
      {showFaq && faqItems.length > 0 && (
        <section id="support-faq-section" className="scroll-mt-20 pt-2 space-y-3">
          <h2 className="text-base sm:text-lg font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 px-1">
            <HelpCircle className="w-5 h-5 text-[#078091]" />
            <span>
              {isEn ? "Frequently Asked Questions" : "الأسئلة الشائعة"}
            </span>
          </h2>

          <Card className="border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-2xl shadow-2xs overflow-hidden">
            <CardContent className="p-4 sm:p-5">
              <Accordion type="single" collapsible className="w-full space-y-1">
                {faqItems.map((item, idx) => (
                  <AccordionItem
                    key={idx}
                    value={`faq-${idx}`}
                    className="border-b border-slate-100 dark:border-slate-800 last:border-0"
                  >
                    <AccordionTrigger
                      className={`${
                        isEn ? "text-left" : "text-right"
                      } hover:no-underline font-bold text-slate-800 dark:text-slate-100 text-sm py-3.5 leading-relaxed hover:text-[#078091] cursor-pointer`}
                    >
                      {item.q}
                    </AccordionTrigger>
                    <AccordionContent
                      className={`text-slate-600 dark:text-slate-400 text-xs sm:text-sm leading-relaxed pb-4 font-medium ${
                        isEn ? "text-left" : "text-right"
                      }`}
                    >
                      {item.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        </section>
      )}
    </div>
  );
}
