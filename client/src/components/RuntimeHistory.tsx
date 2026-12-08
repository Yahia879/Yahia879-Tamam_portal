import { Eye } from "lucide-react";
import { RuntimeActorLabel } from "@/components/RuntimeActorLabel";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LogSource } from "@shared/runtime-log";
import type { RuntimeHistoryEntry } from "@shared/runtime-log-view";

export const historyActions = [
  { id: "CREATE", label: "إنشاء", variant: "secondary" },
  { id: "UPDATE", label: "تعديل", variant: "outline" },
  { id: "DELETE", label: "حذف", variant: "destructive" },
] as const;
const time = new Intl.DateTimeFormat("ar-SA", {
  dateStyle: "medium", timeStyle: "medium", calendar: "gregory", timeZone: "Asia/Riyadh",
});

function Action({ entry }: { entry: RuntimeHistoryEntry }) {
  const action = historyActions.find(item => item.id === entry.action);
  return <Badge variant={action?.variant ?? "secondary"}>{action?.label ?? entry.action}</Badge>;
}

type RowsProps = {
  entries: RuntimeHistoryEntry[];
  showDetails(entry: RuntimeHistoryEntry): void;
  sourceLabel(source: LogSource): string;
};

export function RuntimeHistoryRows({ entries, showDetails, sourceLabel }: RowsProps) {
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableHeader className="bg-muted/30">
            <TableRow>
              <TableHead scope="col" className="text-start">السجل</TableHead>
              <TableHead scope="col" className="text-start">التغيير</TableHead>
              <TableHead scope="col" className="text-start">المصدر</TableHead>
              <TableHead scope="col" className="text-start">المنفّذ</TableHead>
              <TableHead scope="col" className="text-start">التاريخ والوقت</TableHead>
              <TableHead scope="col"><span className="sr-only">التفاصيل</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map(entry => (
              <TableRow key={entry.id}>
                <TableCell className="max-w-48 whitespace-normal">
                  <bdi className="break-all font-mono text-xs font-semibold">{entry.table} #{entry.recordId}</bdi>
                </TableCell>
                <TableCell><Action entry={entry} /></TableCell>
                <TableCell>{sourceLabel(entry.source)}</TableCell>
                <TableCell className="max-w-36 whitespace-normal text-xs"><RuntimeActorLabel name={entry.actorName} id={entry.userId} /></TableCell>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{time.format(entry.timestamp)}</TableCell>
                <TableCell className="text-end"><Button size="icon" variant="ghost"
                  aria-label={"تفاصيل التغيير " + entry.recordId} onClick={() => showDetails(entry)}><Eye /></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y divide-border md:hidden">
        {entries.map(entry => (
          <li key={entry.id} className="space-y-2 px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <bdi className="break-all font-mono text-xs font-semibold">{entry.table} #{entry.recordId}</bdi>
              <Button size="icon" variant="ghost" className="-mt-2 shrink-0"
                aria-label={"تفاصيل التغيير " + entry.recordId} onClick={() => showDetails(entry)}><Eye /></Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <Action entry={entry} /><span>{sourceLabel(entry.source)}</span><time>{time.format(entry.timestamp)}</time>
              {entry.userId !== undefined && <RuntimeActorLabel name={entry.actorName} id={entry.userId} />}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function displayValue(value: unknown) {
  if (value === "[redacted]") return "محجوب";
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "نعم" : "لا";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const boqSnapshot = z.object({
  total: z.number().int().nonnegative(),
  allocations: z.array(z.object({ quantityScheduleId: z.number().int().positive(), quantity: z.string() })).max(100),
});

function HistoryValue({ field, value }: { field: string; value: unknown }) {
  if (field === "boqAllocations" || field === "boqSettlements") {
    const parsed = boqSnapshot.safeParse(value);
    if (parsed.success) {
      const { total, allocations } = parsed.data;
      return (
        <div className="space-y-1 text-xs">
          <p className="text-muted-foreground">{total} بند</p>
          <ul className="space-y-1">
            {allocations.map(({ quantityScheduleId, quantity }, index) => (
              <li key={index}>بند <bdi>#{quantityScheduleId}</bdi> · الكمية <bdi>{quantity}</bdi></li>
            ))}
          </ul>
          {total > allocations.length && <p className="text-muted-foreground">المعروض {allocations.length} من {total}</p>}
        </div>
      );
    }
  }
  return <bdi>{displayValue(value)}</bdi>;
}

export function RuntimeHistoryDetails({ entry, sourceLabel }: { entry: RuntimeHistoryEntry; sourceLabel: RowsProps["sourceLabel"] }) {
  const fields = entry.changedFields ?? Object.keys(entry.newValues ?? entry.oldValues ?? {});
  return (
    <div className="max-h-[68vh] space-y-4 overflow-auto">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
        <Action entry={entry} />
        <bdi className="break-all font-mono text-xs text-foreground">{entry.table} #{entry.recordId}</bdi>
        <span>{sourceLabel(entry.source)}</span>
        <time>{time.format(entry.timestamp)}</time>
        {entry.userId !== undefined && <span>الحساب <RuntimeActorLabel name={entry.actorName} id={entry.userId} /></span>}
        {entry.userRole && <bdi>{entry.userRole}</bdi>}
        {entry.operation && <bdi className="font-mono text-xs">{entry.operation}</bdi>}
        {entry.requestId && <bdi className="break-all font-mono text-xs">{entry.requestId}</bdi>}
      </div>
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full table-fixed text-start text-sm">
          <thead className="bg-muted/65">
            <tr><th scope="col" className="p-3 text-start">الحقل</th><th scope="col" className="p-3 text-start">قبل</th><th scope="col" className="p-3 text-start">بعد</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {fields.map(field => (
              <tr key={field}>
                <th scope="row" className="break-all p-3 text-start font-mono text-xs font-medium"><bdi>{field === "boqAllocations" ? "بنود الدفعة" : field === "boqSettlements" ? "بنود التسوية" : field}</bdi></th>
                <td className="break-words p-3 text-muted-foreground"><HistoryValue field={field} value={entry.oldValues?.[field]} /></td>
                <td className="break-words p-3"><HistoryValue field={field} value={entry.newValues?.[field]} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
