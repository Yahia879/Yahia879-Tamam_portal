import { MessageSquare, Paperclip } from "lucide-react";
import {
  getRequesterType,
  getSafeAttachments,
  getSafeReplies,
  getTicketTypeLabel,
} from "../utils/ticketHelpers";
import {
  SenderAvatar,
  SenderIdentityBadge,
  TicketStatusBadge,
  TicketTypeIcon,
} from "./SupportTicketBadges";

export interface SupportTicketCardData {
  id: number;
  ticketType: string;
  description: string;
  status: string;
  attachments?: unknown;
  replies?: unknown;
  createdAt: string | Date;
  userName?: string | null;
  userRole?: string | null;
  requesterType?: string | null;
}

interface SupportTicketCardProps {
  ticket: SupportTicketCardData;
  selected: boolean;
  onClick: () => void;
  showSender?: boolean;
  isEn?: boolean;
}

export function SupportTicketCard({
  ticket,
  selected,
  onClick,
  showSender = false,
  isEn = false,
}: SupportTicketCardProps) {
  const isBeneficiary =
    showSender &&
    getRequesterType(ticket.userRole, ticket.requesterType) ===
      "service_requester";
  const repliesCount = getSafeReplies(ticket.replies).filter(
    r => r.senderId !== 0
  ).length;
  const attachmentCount = getSafeAttachments(ticket.attachments).length;

  const accentBorder = showSender
    ? isBeneficiary
      ? isEn
        ? "border-l-[3px] border-l-emerald-500"
        : "border-r-[3px] border-r-emerald-500"
      : isEn
        ? "border-l-[3px] border-l-[#2C558D]"
        : "border-r-[3px] border-r-[#2C558D]"
    : ticket.status === "resolved"
      ? isEn
        ? "border-l-[3px] border-l-emerald-500"
        : "border-r-[3px] border-r-emerald-500"
      : ticket.status === "needs_clarification"
        ? isEn
          ? "border-l-[3px] border-l-amber-500"
          : "border-r-[3px] border-r-amber-500"
        : isEn
          ? "border-l-[3px] border-l-[#078091]"
          : "border-r-[3px] border-r-[#078091]";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`w-full block cursor-pointer transition-all border rounded-2xl p-3.5 space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#078091]/40 ${
        isEn ? "text-left" : "text-right"
      } ${accentBorder} ${
        selected
          ? "border-[#078091] bg-[#078091]/[0.05] dark:bg-teal-950/30 ring-1 ring-[#078091]/20 shadow-sm"
          : isBeneficiary
            ? "border-emerald-200/70 dark:border-emerald-900/60 bg-emerald-50/20 dark:bg-emerald-950/10 hover:border-emerald-300 dark:hover:border-emerald-700 hover:bg-emerald-50/40"
            : "border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#078091]/40 dark:hover:border-slate-700 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 shadow-2xs"
      }`}
    >
      {/* Top Row: #ID & Date | Status */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
          <span className="font-mono font-bold text-slate-700 dark:text-slate-200 tabular-nums">
            #{ticket.id}
          </span>
          <span className="opacity-40">•</span>
          <span className="truncate font-medium tabular-nums">
            {new Date(ticket.createdAt).toLocaleDateString(
              isEn ? "en-US" : "ar-SA",
              { year: "numeric", month: "short", day: "numeric" }
            )}
          </span>
        </div>
        <TicketStatusBadge status={ticket.status} isEn={isEn} />
      </div>

      {/* Sender Row (Admin View) */}
      {showSender && (
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <SenderAvatar
              name={ticket.userName}
              role={ticket.userRole}
              explicitType={ticket.requesterType}
              size="sm"
            />
            <span className="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100 truncate">
              {ticket.userName || (isEn ? "User" : "مستخدم")}
            </span>
          </div>
          <SenderIdentityBadge
            role={ticket.userRole}
            explicitType={ticket.requesterType}
            isEn={isEn}
          />
        </div>
      )}

      {/* Type + Description */}
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white">
          <TicketTypeIcon type={ticket.ticketType} className="w-3.5 h-3.5" />
          <span className="truncate">
            {getTicketTypeLabel(ticket.ticketType, isEn)}
          </span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed font-medium break-words">
          {ticket.description}
        </p>
      </div>

      {/* Meta Footer */}
      {(repliesCount > 0 || attachmentCount > 0) && (
        <div className="flex items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          {repliesCount > 0 && (
            <span className="inline-flex items-center gap-1 text-[#078091] dark:text-teal-400">
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">
                {isEn ? `${repliesCount} replies` : `${repliesCount} ردود`}
              </span>
            </span>
          )}
          {attachmentCount > 0 && (
            <span className="inline-flex items-center gap-1">
              <Paperclip className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">
                {isEn
                  ? `${attachmentCount} files`
                  : `${attachmentCount} مرفقات`}
              </span>
            </span>
          )}
        </div>
      )}
    </button>
  );
}
