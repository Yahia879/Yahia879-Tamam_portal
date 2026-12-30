import {
  Clock,
  Copy,
  Database,
  Eye,
  Lock,
  Monitor,
  Pencil,
  PlusCircle,
  Server,
  Smartphone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { RuntimeActorLabel } from "@/components/RuntimeActorLabel";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LogSource } from "@shared/runtime-log";
import type { RuntimeHistoryEntry } from "@shared/runtime-log-view";

export const historyActions = [
  { id: "CREATE", label: "إنشاء", variant: "secondary" },
  { id: "UPDATE", label: "تعديل", variant: "outline" },
  { id: "DELETE", label: "حذف", variant: "destructive" },
] as const;

const arabicNumber = new Intl.NumberFormat("ar-SA");
const time = new Intl.DateTimeFormat("ar-SA", {
  dateStyle: "medium",
  timeStyle: "medium",
  calendar: "gregory",
  timeZone: "Asia/Riyadh",
});

const actionStyles = {
  CREATE: {
    label: "إنشاء",
    icon: PlusCircle,
    className:
      "bg-emerald-500/12 text-emerald-700 ring-1 ring-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30",
  },
  UPDATE: {
    label: "تعديل",
    icon: Pencil,
    className:
      "bg-amber-500/12 text-amber-800 ring-1 ring-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30",
  },
  DELETE: {
    label: "حذف",
    icon: Trash2,
    className:
      "bg-rose-500/12 text-rose-700 ring-1 ring-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/30",
  },
} as const;

function ActionBadge({ entry }: { entry: RuntimeHistoryEntry }) {
  const cfg = actionStyles[entry.action] ?? actionStyles.UPDATE;
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${cfg.className}`}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

function SourcePill({
  source,
  sourceLabel,
}: {
  source: LogSource;
  sourceLabel(source: LogSource): string;
}) {
  const Icon = source === "backend" ? Server : source === "web" ? Monitor : Smartphone;
  const tone =
    source === "backend"
      ? "bg-slate-500/10 text-slate-700 ring-slate-500/20 dark:bg-slate-400/12 dark:text-slate-200 dark:ring-slate-400/25"
      : source === "web"
        ? "bg-teal-500/10 text-teal-700 ring-teal-500/20 dark:bg-teal-400/12 dark:text-teal-200 dark:ring-teal-400/25"
        : "bg-violet-500/10 text-violet-700 ring-violet-500/20 dark:bg-violet-400/12 dark:text-violet-200 dark:ring-violet-400/25";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${tone}`}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span>{sourceLabel(source)}</span>
    </span>
  );
}

type RowsProps = {
  entries: RuntimeHistoryEntry[];
  showDetails(entry: RuntimeHistoryEntry): void;
  sourceLabel(source: LogSource): string;
};

export function RuntimeHistoryRows({ entries, showDetails, sourceLabel }: RowsProps) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-border/70 bg-muted/40 hover:bg-muted/40">
              <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                الجدول والسجل
              </TableHead>
              <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                نوع التغيير
              </TableHead>
              <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                المصدر
              </TableHead>
              <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                المنفّذ
              </TableHead>
              <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                التاريخ والوقت
              </TableHead>
              <TableHead scope="col" className="h-11 px-4 text-left text-xs font-bold text-foreground/80">
                <span className="sr-only">التفاصيل</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-border/60">
            {entries.map(entry => {
              const fieldsCount = entry.changedFields?.length ?? 0;
              return (
                <TableRow
                  key={entry.id}
                  onClick={() => showDetails(entry)}
                  className="group cursor-pointer border-0 transition-colors hover:bg-primary/[0.04] dark:hover:bg-primary/[0.08]"
                >
                  <TableCell className="max-w-72 px-4 py-3.5 whitespace-normal">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted/80 px-2 py-0.5 font-mono text-xs font-semibold text-foreground ring-1 ring-border/70">
                        <Database className="size-3 shrink-0 text-primary" aria-hidden="true" />
                        <bdi dir="ltr" className="break-all">{entry.table}</bdi>
                      </span>
                      <bdi
                        dir="ltr"
                        className="inline-flex items-center rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary tabular-nums"
                      >
                        #{entry.recordId}
                      </bdi>
                    </div>
                    {fieldsCount > 0 && (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {arabicNumber.format(fieldsCount)} {fieldsCount === 1 ? "حقل متأثر" : "حقول متأثرة"}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="px-4 py-3.5">
                    <ActionBadge entry={entry} />
                  </TableCell>
                  <TableCell className="px-4 py-3.5">
                    <SourcePill source={entry.source} sourceLabel={sourceLabel} />
                  </TableCell>
                  <TableCell className="max-w-44 px-4 py-3.5 whitespace-normal text-xs">
                    <RuntimeActorLabel name={entry.actorName} id={entry.userId} />
                  </TableCell>
                  <TableCell className="px-4 py-3.5 whitespace-nowrap text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
                      <time>{time.format(entry.timestamp)}</time>
                    </span>
                  </TableCell>
                  <TableCell className="px-4 py-3.5 text-left" onClick={event => event.stopPropagation()}>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary"
                      aria-label={"تفاصيل التغيير " + entry.recordId}
                      onClick={() => showDetails(entry)}
                    >
                      <Eye className="size-3.5" aria-hidden="true" />
                      <span className="hidden xl:inline">عرض</span>
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <ul className="divide-y divide-border/60 md:hidden">
        {entries.map(entry => {
          const fieldsCount = entry.changedFields?.length ?? 0;
          return (
            <li
              key={entry.id}
              onClick={() => showDetails(entry)}
              className="cursor-pointer space-y-2.5 p-3.5 transition-colors active:bg-primary/5 sm:p-4"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground ring-1 ring-border/60">
                      <Database className="size-3 shrink-0 text-primary" aria-hidden="true" />
                      <bdi dir="ltr" className="break-all">{entry.table}</bdi>
                    </span>
                    <bdi
                      dir="ltr"
                      className="rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary tabular-nums"
                    >
                      #{entry.recordId}
                    </bdi>
                  </div>
                  {fieldsCount > 0 && (
                    <p className="text-[11px] text-muted-foreground">
                      {arabicNumber.format(fieldsCount)} {fieldsCount === 1 ? "حقل متأثر" : "حقول متأثرة"}
                    </p>
                  )}
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 shrink-0 rounded-lg bg-muted/50 text-muted-foreground"
                  aria-label={"تفاصيل التغيير " + entry.recordId}
                  onClick={event => {
                    event.stopPropagation();
                    showDetails(entry);
                  }}
                >
                  <Eye className="size-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <ActionBadge entry={entry} />
                <SourcePill source={entry.source} sourceLabel={sourceLabel} />
                {entry.userId !== undefined && <RuntimeActorLabel name={entry.actorName} id={entry.userId} />}
              </div>
              <div className="flex items-center gap-1.5 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
                <Clock className="size-3 shrink-0" aria-hidden="true" />
                <time>{time.format(entry.timestamp)}</time>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function displayValue(value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "نعم" : "لا";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const boqSnapshot = z.object({
  total: z.number().int().nonnegative(),
  allocations: z
    .array(z.object({ quantityScheduleId: z.number().int().positive(), quantity: z.string() }))
    .max(100),
});

function HistoryValue({ field, value }: { field: string; value: unknown }) {
  if (value === "[redacted]") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground ring-1 ring-border/70">
        <Lock className="size-3 shrink-0" aria-hidden="true" />
        <span>محجوب للخصوصية</span>
      </span>
    );
  }
  if (field === "boqAllocations" || field === "boqSettlements") {
    const parsed = boqSnapshot.safeParse(value);
    if (parsed.success) {
      const { total, allocations } = parsed.data;
      return (
        <div className="space-y-1.5 text-xs">
          <p className="font-medium text-muted-foreground">{arabicNumber.format(total)} بند</p>
          <ul className="flex flex-wrap gap-1.5">
            {allocations.map(({ quantityScheduleId, quantity }, index) => (
              <li
                key={index}
                className="inline-flex items-center gap-1 rounded-md bg-background/80 px-2 py-0.5 text-[11px] ring-1 ring-border/70"
              >
                <span>بند</span>
                <bdi dir="ltr" className="font-mono font-semibold">#{quantityScheduleId}</bdi>
                <span className="text-muted-foreground">·</span>
                <span>الكمية</span>
                <bdi dir="ltr" className="font-mono font-semibold">{quantity}</bdi>
              </li>
            ))}
          </ul>
          {total > allocations.length && (
            <p className="text-[11px] text-muted-foreground">
              المعروض {arabicNumber.format(allocations.length)} من {arabicNumber.format(total)}
            </p>
          )}
        </div>
      );
    }
  }
  const formatted = displayValue(value);
  if (formatted === "—") {
    return <span className="text-muted-foreground/60">—</span>;
  }
  return <bdi className="break-words">{formatted}</bdi>;
}

function fieldLabel(field: string) {
  if (field === "boqAllocations") return "بنود الدفعة";
  if (field === "boqSettlements") return "بنود التسوية";
  return field;
}

export function RuntimeHistoryDetails({
  entry,
  sourceLabel,
}: {
  entry: RuntimeHistoryEntry;
  sourceLabel: RowsProps["sourceLabel"];
}) {
  const fields = entry.changedFields ?? Object.keys(entry.newValues ?? entry.oldValues ?? {});

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`تم نسخ ${label}`);
    } catch {
      toast.error("تعذّر النسخ إلى الحافظة");
    }
  }

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pe-1">
      <div className="rounded-xl border border-border/70 bg-gradient-to-l from-primary/[0.06] via-muted/40 to-muted/20 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ActionBadge entry={entry} />
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-background/90 px-2.5 py-1 font-mono text-xs font-semibold text-foreground shadow-2xs ring-1 ring-border/70">
              <Database className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <bdi dir="ltr" className="break-all">{entry.table} #{entry.recordId}</bdi>
            </span>
            <SourcePill source={entry.source} sourceLabel={sourceLabel} />
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <time>{time.format(entry.timestamp)}</time>
          </span>
        </div>

        {(entry.userId !== undefined || entry.userRole || entry.operation || entry.requestId) && (
          <div className="mt-3 grid gap-2.5 border-t border-border/60 pt-3 text-xs sm:grid-cols-2">
            {entry.userId !== undefined && (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-muted-foreground">المنفّذ:</span>
                <RuntimeActorLabel name={entry.actorName} id={entry.userId} />
              </div>
            )}
            {entry.userRole && (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-muted-foreground">الدور:</span>
                <bdi className="rounded-md bg-background/80 px-2 py-0.5 font-medium text-foreground ring-1 ring-border/60">
                  {entry.userRole}
                </bdi>
              </div>
            )}
            {entry.operation && (
              <div className="flex min-w-0 flex-wrap items-center gap-2 sm:col-span-2">
                <span className="shrink-0 text-muted-foreground">العملية:</span>
                <bdi dir="ltr" className="max-w-full break-all rounded-md bg-background/80 px-2 py-0.5 font-mono text-[11px] font-medium text-foreground ring-1 ring-border/60">
                  {entry.operation}
                </bdi>
              </div>
            )}
            {entry.requestId && (
              <div className="flex min-w-0 flex-wrap items-center gap-2 sm:col-span-2">
                <span className="shrink-0 text-muted-foreground">معرّف الطلب:</span>
                <bdi dir="ltr" className="max-w-full break-all rounded-md bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground ring-1 ring-border/60">
                  {entry.requestId}
                </bdi>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-primary"
                  onClick={() => void copyText(entry.requestId!, "معرّف الطلب")}
                >
                  <Copy className="size-3" aria-hidden="true" />
                  نسخ
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-3.5 py-2.5 text-xs sm:px-4">
          <span className="font-bold text-foreground">
            مقارنة القيم ({arabicNumber.format(fields.length)} {fields.length === 1 ? "حقل" : "حقول"})
          </span>
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-rose-500/70" /> القيمة السابقة
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-2 rounded-full bg-emerald-500/70" /> القيمة الجديدة
            </span>
          </div>
        </div>

        {/* Desktop 3-column diff table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full table-fixed text-right text-sm">
            <thead className="border-b border-border/60 bg-muted/25 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="w-[28%] px-4 py-2.5 text-right font-semibold">الحقل</th>
                <th scope="col" className="w-[36%] px-4 py-2.5 text-right font-semibold">قبل التغيير</th>
                <th scope="col" className="w-[36%] px-4 py-2.5 text-right font-semibold">بعد التغيير</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {fields.map(field => {
                const oldVal = entry.oldValues?.[field];
                const newVal = entry.newValues?.[field];
                const hasOld = oldVal !== undefined && oldVal !== null;
                const hasNew = newVal !== undefined && newVal !== null;
                return (
                  <tr key={field} className="transition-colors hover:bg-muted/20">
                    <th scope="row" className="break-all px-4 py-3 text-right align-top font-mono text-xs font-semibold text-foreground">
                      <bdi dir={field === "boqAllocations" || field === "boqSettlements" ? "rtl" : "ltr"}>
                        {fieldLabel(field)}
                      </bdi>
                    </th>
                    <td
                      className={`break-words px-4 py-3 align-top text-xs ${
                        hasOld && entry.action !== "CREATE"
                          ? "bg-rose-500/[0.045] text-rose-900/90 dark:bg-rose-500/[0.08] dark:text-rose-200"
                          : "text-muted-foreground"
                      }`}
                    >
                      <HistoryValue field={field} value={oldVal} />
                    </td>
                    <td
                      className={`break-words px-4 py-3 align-top text-xs font-medium ${
                        hasNew && entry.action !== "DELETE"
                          ? "bg-emerald-500/[0.045] text-emerald-950 dark:bg-emerald-500/[0.08] dark:text-emerald-200"
                          : "text-muted-foreground"
                      }`}
                    >
                      <HistoryValue field={field} value={newVal} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile stacked diff cards */}
        <ul className="divide-y divide-border/60 md:hidden">
          {fields.map(field => {
            const oldVal = entry.oldValues?.[field];
            const newVal = entry.newValues?.[field];
            const hasOld = oldVal !== undefined && oldVal !== null;
            const hasNew = newVal !== undefined && newVal !== null;
            return (
              <li key={field} className="space-y-2 p-3.5 text-xs">
                <div className="font-mono font-semibold text-foreground">
                  <bdi
                    dir={field === "boqAllocations" || field === "boqSettlements" ? "rtl" : "ltr"}
                    className="inline-block break-all rounded-md bg-muted px-2 py-0.5 ring-1 ring-border/60"
                  >
                    {fieldLabel(field)}
                  </bdi>
                </div>
                <div className="grid gap-1.5">
                  <div
                    className={`rounded-lg border px-3 py-2 ${
                      hasOld && entry.action !== "CREATE"
                        ? "border-rose-500/20 bg-rose-500/[0.06] text-rose-900 dark:text-rose-200"
                        : "border-border/50 bg-muted/20 text-muted-foreground"
                    }`}
                  >
                    <span className="mb-1 block text-[10px] font-semibold opacity-75">قبل التغيير</span>
                    <div className="break-words">
                      <HistoryValue field={field} value={oldVal} />
                    </div>
                  </div>
                  <div
                    className={`rounded-lg border px-3 py-2 font-medium ${
                      hasNew && entry.action !== "DELETE"
                        ? "border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-950 dark:text-emerald-200"
                        : "border-border/50 bg-muted/20 text-muted-foreground"
                    }`}
                  >
                    <span className="mb-1 block text-[10px] font-semibold opacity-75">بعد التغيير</span>
                    <div className="break-words">
                      <HistoryValue field={field} value={newVal} />
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
