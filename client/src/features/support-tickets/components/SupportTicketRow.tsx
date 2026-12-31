import {
  formatRelativeDate,
  getRequesterType,
  getRoleDisplayLabel,
  getTicketTypeLabel,
} from "../utils/ticketHelpers";
import type { SupportTicketCardData } from "./SupportTicketCard";
import { SenderAvatar } from "./SupportTicketBadges";

interface SupportTicketRowProps {
  ticket: SupportTicketCardData;
  selected: boolean;
  onClick: () => void;
  showSender?: boolean;
  isEn?: boolean;
}

const STATUS_STYLE: Record<string, { dot: string; labelAr: string; labelEn: string }> = {
  pending: { dot: "bg-sky-500", labelAr: "قيد الانتظار", labelEn: "Pending" },
  needs_clarification: { dot: "bg-amber-500", labelAr: "تحتاج توضيح", labelEn: "Clarification" },
  resolved: { dot: "bg-emerald-500", labelAr: "تم الحل", labelEn: "Resolved" },
};

export function SupportTicketRow({
  ticket,
  selected,
  onClick,
  showSender = false,
  isEn = false,
}: SupportTicketRowProps) {
  const isBeneficiary =
    showSender &&
    getRequesterType(ticket.userRole, ticket.requesterType) ===
      "service_requester";
  const statusMeta = STATUS_STYLE[ticket.status] || STATUS_STYLE.pending;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`relative w-full px-4 py-3.5 transition-colors cursor-pointer focus:outline-none focus-visible:bg-[#078091]/[0.06] ${
        isEn ? "text-left" : "text-right"
      } ${
        selected
          ? "bg-[#078091]/[0.07] dark:bg-teal-950/35"
          : "bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/45"
      }`}
    >
      {selected && (
        <span
          aria-hidden="true"
          className={`absolute inset-y-2 ${
            isEn ? "left-0 rounded-r-full" : "right-0 rounded-l-full"
          } w-[3px] bg-[#078091]`}
        />
      )}

      <div className="flex items-start gap-3">
        {showSender ? (
          <SenderAvatar
            name={ticket.userName}
            role={ticket.userRole}
            explicitType={ticket.requesterType}
            size="sm"
          />
        ) : (
          <span
            className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${statusMeta.dot}`}
            title={isEn ? statusMeta.labelEn : statusMeta.labelAr}
          />
        )}

        <div className="flex-1 min-w-0 space-y-1">
          {/* Row 1: Name / Type  —  Time */}
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-[13px] truncate ${
                selected
                  ? "font-extrabold text-[#065F6D] dark:text-teal-200"
                  : "font-bold text-slate-900 dark:text-slate-100"
              }`}
            >
              {showSender
                ? ticket.userName || (isEn ? "User" : "مستخدم")
                : getTicketTypeLabel(ticket.ticketType, isEn)}
            </span>
            <span className="text-[11px] font-medium text-muted-foreground shrink-0 tabular-nums">
              {formatRelativeDate(ticket.createdAt, isEn)}
            </span>
          </div>

          {/* Row 2: Clean 1-line preview */}
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-medium leading-relaxed">
            {ticket.description}
          </p>

          {/* Row 3: Quiet inline status + identity (no loud pill soup!) */}
          <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300 shrink-0">
              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
              <span>{isEn ? statusMeta.labelEn : statusMeta.labelAr}</span>
            </span>

            {showSender ? (
              <span
                className={`text-[10px] font-bold truncate max-w-[115px] ${
                  isBeneficiary
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-[#2C558D] dark:text-blue-300"
                }`}
              >
                {isBeneficiary
                  ? isEn
                    ? "Beneficiary"
                    : "طالب خدمة"
                  : getRoleDisplayLabel(ticket.userRole, isEn)}
              </span>
            ) : (
              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                #{ticket.id}
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}
