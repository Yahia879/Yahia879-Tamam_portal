import React, { useEffect, useRef } from "react";
import {
  ArrowRight,
  ArrowLeft,
  Info,
  Loader2,
  MessageSquare,
  Paperclip,
  Send,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  getSafeAttachments,
  getSafeReplies,
  SUPPORT_FILE_ACCEPT,
  type SupportTicketStatus,
} from "../utils/ticketHelpers";
import { FileThumbnail } from "./FileThumbnail";
import {
  SenderAvatar,
  SenderIdentityBadge,
  TicketStatusBadge,
  TicketTypePill,
} from "./SupportTicketBadges";

export interface SupportTicketDetailData {
  id: number;
  ticketType: string;
  description: string;
  status: string;
  attachments?: unknown;
  replies?: unknown;
  createdAt: string | Date;
  userName?: string | null;
  userEmail?: string | null;
  userRole?: string | null;
  requesterType?: string | null;
}

interface SupportConversationPanelProps {
  ticket: SupportTicketDetailData | null | undefined;
  isLoading: boolean;
  currentUserId?: number;
  isAdmin?: boolean;
  isEn?: boolean;
  onClose: () => void;
  onStatusChange?: (status: SupportTicketStatus) => void;
  isUpdatingStatus?: boolean;
  replyMessage: string;
  onReplyMessageChange: (value: string) => void;
  replyAttachments: string[];
  onReplyFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onReplyPaste?: (e: React.ClipboardEvent) => void;
  onRemoveReplyAttachment: (index: number) => void;
  replyUploading: boolean;
  onSendReply: (e: React.FormEvent) => void;
  isSendingReply: boolean;
  onPreviewAttachment: (url: string) => void;
  replyInputId: string;
  emptyTitle?: string;
  emptyDescription?: string;
}

export function SupportConversationPanel({
  ticket,
  isLoading,
  currentUserId,
  isAdmin = false,
  isEn = false,
  onClose,
  onStatusChange,
  isUpdatingStatus = false,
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
  emptyTitle,
  emptyDescription,
}: SupportConversationPanelProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const replyList = getSafeReplies(ticket?.replies);
  const ticketAttachments = getSafeAttachments(ticket?.attachments);

  useEffect(() => {
    if (!ticket || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [ticket?.id, replyList.length]);

  if (isLoading) {
    return (
      <Card className="border border-slate-200/80 dark:border-slate-800 rounded-2xl h-[62dvh] lg:h-[calc(100dvh-280px)] lg:min-h-[540px] lg:max-h-[760px] bg-white dark:bg-slate-900 flex flex-col items-center justify-center gap-3 shadow-xs">
        <Loader2 className="w-7 h-7 animate-spin text-[#078091]" />
        <p className="text-xs sm:text-sm font-semibold text-muted-foreground">
          {isEn ? "Loading conversation..." : "جاري تحميل تفاصيل التذكرة..."}
        </p>
      </Card>
    );
  }

  if (!ticket) {
    return (
      <Card className="border border-dashed border-2 border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 rounded-2xl h-full min-h-[380px] lg:h-[calc(100dvh-280px)] lg:min-h-[540px] lg:max-h-[760px] flex flex-col items-center justify-center text-center p-8">
        <div className="w-16 h-16 rounded-2xl bg-[#078091]/10 text-[#078091] flex items-center justify-center mb-4">
          <MessageSquare className="w-8 h-8" />
        </div>
        <h3 className="text-base sm:text-lg font-bold text-slate-800 dark:text-slate-100 mb-1.5">
          {emptyTitle ||
            (isEn ? "Select a ticket to view details" : "اختر تذكرة لعرض التفاصيل")}
        </h3>
        <p className="text-xs sm:text-sm text-muted-foreground max-w-sm leading-relaxed font-medium">
          {emptyDescription ||
            (isEn
              ? "Click any ticket from the list to preview its description, attachments, and conversation history."
              : "اضغط على أي تذكرة من القائمة لعرض التفاصيل والمرفقات ومتابعة المراسلات والرد عليها.")}
        </p>
      </Card>
    );
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (replyMessage.trim() || replyAttachments.length > 0) {
        onSendReply(e as unknown as React.FormEvent);
      }
    }
  };

  return (
    <Card className="border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm flex flex-col h-[78dvh] min-h-[500px] lg:h-[calc(100dvh-280px)] lg:min-h-[540px] lg:max-h-[760px] bg-white dark:bg-slate-900">
      {/* Header */}
      <div className="p-3.5 sm:p-4 bg-slate-50/80 dark:bg-slate-950/70 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="lg:hidden h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 cursor-pointer"
              title={isEn ? "Back to list" : "العودة للقائمة"}
            >
              {isEn ? (
                <ArrowLeft className="w-4 h-4" />
              ) : (
                <ArrowRight className="w-4 h-4" />
              )}
            </Button>

            {isAdmin && (
              <SenderAvatar
                name={ticket.userName}
                role={ticket.userRole}
                explicitType={ticket.requesterType}
                size="md"
              />
            )}

            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono font-bold bg-slate-200/70 dark:bg-slate-800 px-2 py-0.5 rounded-md text-slate-700 dark:text-slate-200 tabular-nums">
                  #{ticket.id}
                </span>
                <TicketTypePill type={ticket.ticketType} isEn={isEn} />
                {isAdmin && (
                  <SenderIdentityBadge
                    role={ticket.userRole}
                    explicitType={ticket.requesterType}
                    isEn={isEn}
                  />
                )}
                {!isAdmin && (
                  <TicketStatusBadge status={ticket.status} isEn={isEn} />
                )}
              </div>

              <p className="text-[11px] sm:text-xs text-muted-foreground font-medium truncate">
                {isAdmin ? (
                  <>
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {ticket.userName || (isEn ? "User" : "مستخدم")}
                    </span>
                    {ticket.userEmail ? (
                      <span className="mx-1.5 opacity-80" dir="ltr">
                        ({ticket.userEmail})
                      </span>
                    ) : null}
                    <span className="mx-1">•</span>
                  </>
                ) : null}
                <span className="tabular-nums">
                  {new Date(ticket.createdAt).toLocaleString(
                    isEn ? "en-US" : "ar-SA",
                    {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    }
                  )}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            {isAdmin && onStatusChange ? (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-muted-foreground hidden sm:inline">
                  {isEn ? "Status:" : "الحالة:"}
                </span>
                <Select
                  value={ticket.status}
                  onValueChange={val =>
                    onStatusChange(val as SupportTicketStatus)
                  }
                  disabled={isUpdatingStatus}
                >
                  <SelectTrigger className="w-[150px] h-9 rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold shadow-2xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="text-xs font-semibold">
                    <SelectItem value="pending">
                      {isEn ? "Pending" : "قيد الانتظار"}
                    </SelectItem>
                    <SelectItem value="resolved">
                      {isEn ? "Resolved" : "تم الحل"}
                    </SelectItem>
                    <SelectItem value="needs_clarification">
                      {isEn ? "Needs Clarification" : "تحتاج توضيح"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="hidden lg:inline-flex w-8 h-8 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-800 cursor-pointer"
              title={isEn ? "Close" : "إغلاق المعاينة"}
            >
              <X className="w-4 h-4 text-slate-500" />
            </Button>
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50/35 dark:bg-slate-950/20 space-y-5 support-scroller"
      >
        {/* Original Ticket Description */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="w-6 h-6 rounded-lg bg-[#078091]/10 text-[#078091] flex items-center justify-center shrink-0">
              <User className="w-3.5 h-3.5" />
            </div>
            <span>
              {isAdmin
                ? isEn
                  ? "Ticket Description"
                  : "تفاصيل التذكرة الواردة"
                : isEn
                  ? "Your Report Details"
                  : "تفاصيل بلاغك"}
            </span>
          </div>

          <p className="text-slate-700 dark:text-slate-200 text-sm leading-relaxed whitespace-pre-wrap font-medium break-words">
            {ticket.description}
          </p>

          {ticketAttachments.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <span className="text-xs font-bold text-muted-foreground flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5" />
                {isEn
                  ? `Attachments (${ticketAttachments.length})`
                  : `المرفقات (${ticketAttachments.length})`}
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                {ticketAttachments.map((url, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onPreviewAttachment(url)}
                    className="group block border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden hover:border-[#078091] hover:shadow-sm transition-all bg-white dark:bg-slate-950 aspect-square w-full p-0 cursor-pointer"
                    title={isEn ? "Preview attachment" : "معاينة المرفق"}
                  >
                    <FileThumbnail url={url} isEn={isEn} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Divider */}
        <div className="relative flex items-center justify-center">
          <Separator className="w-full" />
          <span className="absolute bg-slate-50 dark:bg-slate-950 px-3 text-[11px] font-bold text-muted-foreground">
            {isEn ? "Conversation & Replies" : "الردود والمراسلات"}
          </span>
        </div>

        {/* Replies */}
        <div className="space-y-3.5">
          {replyList.length > 0 ? (
            replyList.map(reply => {
              const isSystem = reply.senderId === 0;
              const isMe = !isSystem && reply.senderId === currentUserId;
              const replyFiles = getSafeAttachments(reply.attachments);

              if (isSystem) {
                return (
                  <div
                    key={reply.id}
                    className="mx-auto max-w-xl bg-[#078091]/[0.05] dark:bg-teal-950/30 border border-[#078091]/20 dark:border-teal-800/60 rounded-2xl px-4 py-3 text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 space-y-1.5"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#078091] dark:text-teal-300">
                      <Info className="w-3.5 h-3.5 shrink-0" />
                      <span>{reply.senderName || "فريق الدعم الفني"}</span>
                      <span className="text-muted-foreground font-medium">
                        •{" "}
                        {new Date(reply.createdAt).toLocaleTimeString(
                          isEn ? "en-US" : "ar-SA",
                          { hour: "numeric", minute: "2-digit" }
                        )}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed font-medium break-words">
                      {reply.message}
                    </p>
                  </div>
                );
              }

              return (
                <div
                  key={reply.id}
                  className={`flex gap-2.5 max-w-[92%] sm:max-w-[82%] ${
                    isMe ? "ms-auto flex-row-reverse" : "me-auto"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 text-xs font-extrabold ${
                      isMe
                        ? "bg-[#078091]/12 text-[#078091] border-[#078091]/25"
                        : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                    }`}
                  >
                    {(reply.senderName || "م").trim().charAt(0)}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div
                      className={`rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-2xs ${
                        isMe
                          ? "bg-[#078091] text-white rounded-te-sm"
                          : "bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 rounded-ts-sm"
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
                              className="block border border-slate-200/50 dark:border-slate-700 rounded-lg overflow-hidden hover:opacity-90 bg-white dark:bg-slate-950 aspect-square w-full p-0 cursor-pointer"
                            >
                              <FileThumbnail url={url} isEn={isEn} />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-bold text-muted-foreground block px-1 ${
                        isMe ? "text-end" : "text-start"
                      }`}
                    >
                      {reply.senderName} •{" "}
                      {new Date(reply.createdAt).toLocaleTimeString(
                        isEn ? "en-US" : "ar-SA",
                        { hour: "numeric", minute: "2-digit" }
                      )}
                    </span>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="text-center text-xs text-muted-foreground py-8 font-medium">
              {isEn
                ? "No replies yet. Start the conversation below."
                : "لا توجد ردود على هذه التذكرة بعد."}
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
        {replyAttachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3.5 pt-3 pb-1">
            {replyAttachments.map((url, idx) => (
              <div
                key={idx}
                className="relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 shadow-2xs"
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

        <form onSubmit={onSendReply} className="p-3 sm:p-3.5 flex items-end gap-2.5">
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
            onClick={() => document.getElementById(replyInputId)?.click()}
            disabled={replyUploading}
            className="h-11 w-11 shrink-0 rounded-xl border-slate-200 dark:border-slate-700 hover:border-[#078091] hover:text-[#078091] cursor-pointer"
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
              isAdmin
                ? isEn
                  ? "Write a reply... (Enter to send, Shift+Enter for new line)"
                  : "اكتب ردك هنا... (Enter للإرسال، Shift+Enter لسطر جديد)"
                : isEn
                  ? "Type a reply or clarification... (Enter to send)"
                  : "اكتب ردك أو توضيحك لفريق الدعم... (Enter للإرسال)"
            }
            className={`min-h-[44px] max-h-32 resize-none flex-1 rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 focus-visible:bg-white dark:focus-visible:bg-slate-900 focus-visible:ring-[#078091]/40 text-sm py-2.5 leading-relaxed ${
              isEn ? "text-left" : "text-right"
            }`}
          />

          <Button
            type="submit"
            size="icon"
            className="h-11 w-11 shrink-0 rounded-xl bg-[#078091] hover:bg-[#066d7c] text-white shadow-sm cursor-pointer disabled:opacity-50"
            disabled={
              isSendingReply ||
              replyUploading ||
              (!replyMessage.trim() && replyAttachments.length === 0)
            }
            title={isEn ? "Send reply" : "إرسال الرد"}
          >
            {isSendingReply ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className={`w-4 h-4 ${isEn ? "" : "rotate-180"}`} />
            )}
          </Button>
        </form>
      </div>
    </Card>
  );
}
