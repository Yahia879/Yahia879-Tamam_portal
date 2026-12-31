import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Lightbulb,
  Sparkles,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  getRequesterType,
  getRoleDisplayLabel,
  getTicketTypeLabel,
} from "../utils/ticketHelpers";

export function TicketTypeIcon({
  type,
  className = "w-4 h-4",
}: {
  type: string;
  className?: string;
}) {
  switch (type) {
    case "technical_issue":
      return <AlertCircle className={`${className} text-rose-500 shrink-0`} />;
    case "improvement":
      return <Sparkles className={`${className} text-primary shrink-0`} />;
    default:
      return <Lightbulb className={`${className} text-amber-500 shrink-0`} />;
  }
}

export function TicketStatusBadge({
  status,
  isEn = false,
}: {
  status: string;
  isEn?: boolean;
}) {
  switch (status) {
    case "pending":
      return (
        <Badge
          variant="outline"
          className="bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/70 gap-1.5 font-bold rounded-full text-[11px] py-0.5 px-2.5 shrink-0"
        >
          <Clock className="w-3 h-3 shrink-0" />
          <span>{isEn ? "Pending" : "قيد الانتظار"}</span>
        </Badge>
      );
    case "resolved":
      return (
        <Badge
          variant="outline"
          className="bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70 gap-1.5 font-bold rounded-full text-[11px] py-0.5 px-2.5 shrink-0"
        >
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>{isEn ? "Resolved" : "تم الحل"}</span>
        </Badge>
      );
    case "needs_clarification":
      return (
        <Badge
          variant="outline"
          className="bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70 gap-1.5 font-bold rounded-full text-[11px] py-0.5 px-2.5 shrink-0"
        >
          <AlertCircle className="w-3 h-3 shrink-0" />
          <span>{isEn ? "Needs Clarification" : "تحتاج توضيح"}</span>
        </Badge>
      );
    default:
      return (
        <Badge
          variant="secondary"
          className="rounded-full text-[11px] py-0.5 px-2.5 shrink-0"
        >
          {status}
        </Badge>
      );
  }
}

export function SenderIdentityBadge({
  role,
  explicitType,
  isEn = false,
}: {
  role?: string | null;
  explicitType?: string | null;
  isEn?: boolean;
}) {
  const source = getRequesterType(role, explicitType);
  if (source === "service_requester") {
    return (
      <Badge
        variant="outline"
        className="bg-emerald-50 text-emerald-700 border-emerald-200/90 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70 gap-1 font-bold rounded-full text-[10px] py-0.5 px-2 shrink-0"
      >
        <User className="w-2.5 h-2.5 shrink-0" />
        <span>{isEn ? "Beneficiary" : "طالب خدمة"}</span>
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="bg-brand-secondary-2/10 text-brand-secondary-2 border-brand-secondary-2/25 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/70 gap-1 font-bold rounded-full text-[10px] py-0.5 px-2 shrink-0"
    >
      <Building2 className="w-2.5 h-2.5 shrink-0" />
      <span>{getRoleDisplayLabel(role, isEn)}</span>
    </Badge>
  );
}

export function SenderAvatar({
  name,
  role,
  explicitType,
  size = "sm",
}: {
  name?: string | null;
  role?: string | null;
  explicitType?: string | null;
  size?: "sm" | "md";
}) {
  const source = getRequesterType(role, explicitType);
  const initial = (name || "م").trim().charAt(0).toUpperCase();
  const sizeClass =
    size === "md" ? "w-10 h-10 text-sm rounded-xl" : "w-8 h-8 text-xs rounded-lg";
  const colorClass =
    source === "service_requester"
      ? "bg-emerald-100 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
      : "bg-brand-secondary-2/10 text-brand-secondary-2 border-brand-secondary-2/25 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800";

  return (
    <div
      className={`${sizeClass} ${colorClass} border font-extrabold flex items-center justify-center shrink-0 select-none`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}

export function TicketTypePill({
  type,
  isEn = false,
}: {
  type: string;
  isEn?: boolean;
}) {
  const colorMap: Record<string, string> = {
    technical_issue:
      "bg-rose-50/80 text-rose-700 border-rose-200/70 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800/60",
    improvement:
      "bg-primary/10 text-primary border-primary/20 dark:bg-primary/15 dark:border-primary/30",
    suggestion:
      "bg-amber-50/80 text-amber-700 border-amber-200/70 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800/60",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${
        colorMap[type] || colorMap.suggestion
      }`}
    >
      <TicketTypeIcon type={type} className="w-3.5 h-3.5" />
      <span>{getTicketTypeLabel(type, isEn)}</span>
    </span>
  );
}
