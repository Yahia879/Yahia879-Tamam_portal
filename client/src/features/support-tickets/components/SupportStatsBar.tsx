import { AlertCircle, CheckCircle2, Clock, LifeBuoy } from "lucide-react";

interface SupportStatsBarProps {
  total: number;
  pending: number;
  resolved: number;
  needsClarification: number;
  activeStatus: string;
  onSelectStatus: (status: string) => void;
  isEn?: boolean;
  totalLabel?: string;
}

export function SupportStatsBar({
  total,
  pending,
  resolved,
  needsClarification,
  activeStatus,
  onSelectStatus,
  isEn = false,
  totalLabel,
}: SupportStatsBarProps) {
  const items = [
    {
      key: "all",
      label: totalLabel || (isEn ? "All Tickets" : "جميع التذاكر"),
      value: total,
      icon: <LifeBuoy className="w-4 h-4 sm:w-5 sm:h-5" />,
      iconStyle:
        "bg-[#078091]/10 text-[#078091] dark:bg-teal-950/60 dark:text-teal-300",
      activeRing:
        "border-[#078091] ring-2 ring-[#078091]/15 bg-[#078091]/[0.03] dark:bg-teal-950/25",
    },
    {
      key: "pending",
      label: isEn ? "Pending" : "قيد الانتظار",
      value: pending,
      icon: <Clock className="w-4 h-4 sm:w-5 sm:h-5" />,
      iconStyle:
        "bg-sky-100/80 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
      activeRing:
        "border-sky-500 ring-2 ring-sky-500/15 bg-sky-50/40 dark:bg-sky-950/25",
    },
    {
      key: "resolved",
      label: isEn ? "Resolved" : "تم الحل",
      value: resolved,
      icon: <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5" />,
      iconStyle:
        "bg-emerald-100/80 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
      activeRing:
        "border-emerald-500 ring-2 ring-emerald-500/15 bg-emerald-50/40 dark:bg-emerald-950/25",
    },
    {
      key: "needs_clarification",
      label: isEn ? "Needs Clarification" : "تحتاج توضيح",
      value: needsClarification,
      icon: <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5" />,
      iconStyle:
        "bg-amber-100/80 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
      activeRing:
        "border-amber-500 ring-2 ring-amber-500/15 bg-amber-50/40 dark:bg-amber-950/25",
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {items.map(item => {
        const isActive = activeStatus === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() =>
              onSelectStatus(
                activeStatus === item.key && item.key !== "all" ? "all" : item.key
              )
            }
            aria-pressed={isActive}
            className={`group w-full rounded-2xl border p-3.5 sm:p-4 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#078091]/40 ${
              isEn ? "text-left" : "text-right"
            } ${
              isActive
                ? `${item.activeRing} shadow-sm`
                : "border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 shadow-2xs hover:shadow-xs"
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${item.iconStyle}`}
              >
                {item.icon}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs text-muted-foreground font-semibold truncate">
                  {item.label}
                </p>
                <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-50 leading-tight mt-0.5 tabular-nums">
                  {item.value}
                </p>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
