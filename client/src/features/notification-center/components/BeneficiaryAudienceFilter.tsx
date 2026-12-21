import { CalendarDays, Layers3, SlidersHorizontal, UsersRound } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

export type BeneficiaryAudienceSelection = { type: "mawasim"; seasonId: number | null } | { type: "program"; programId: string | null };

const choices = [
  { type: "all", label: "جميع المستفيدين", icon: UsersRound },
  { type: "mawasim", label: "برنامج مواسم", icon: CalendarDays },
  { type: "program", label: "إرسال حسب البرنامج", icon: Layers3 },
] as const;

export function BeneficiaryAudienceFilter({ selection, onChange, disabled }: {
  selection: BeneficiaryAudienceSelection | undefined;
  onChange: (selection: BeneficiaryAudienceSelection | undefined) => void;
  disabled: boolean;
}) {
  const type = selection?.type ?? "all";
  const seasons = trpc.notifications.getBeneficiaryRecipientSeasons.useQuery(undefined, { enabled: type === "mawasim" });
  const programs = trpc.programs.getActive.useQuery(undefined, { enabled: type === "program" });
  const options = type === "mawasim" ? seasons.data?.map(season => ({ id: String(season.id), label: `${season.title} · ${season.hijriYear} هـ` }))
    : programs.data?.map(program => ({ id: program.id, label: program.name }));
  const detailQuery = type === "mawasim" ? seasons : programs;
  const detailLabel = type === "mawasim" ? "الموسم" : "البرنامج المفعّل";
  const selectedId = selection?.type === "mawasim" ? selection.seasonId?.toString() : selection?.programId;

  return (
    <div className="space-y-3 rounded-2xl border border-teal-600/20 bg-linear-to-l from-teal-500/10 via-background to-background p-3.5 sm:p-4">
      <div className="flex items-center gap-2 text-sm font-bold text-foreground">
        <span className="grid size-8 place-items-center rounded-lg bg-teal-500/15 text-teal-700 dark:text-teal-300"><SlidersHorizontal className="size-4" aria-hidden="true" /></span>
        تحديد جمهور الرسالة
      </div>
      <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="فلترة المستفيدين">
        {choices.map(({ type: option, label, icon: Icon }) => (
          <button key={option} type="button" aria-pressed={type === option} disabled={disabled}
            onClick={() => {
              if (type === option) return;
              onChange(option === "mawasim" ? { type: option, seasonId: null }
                : option === "program" ? { type: option, programId: null } : undefined);
            }}
            className={cn("flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-start text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:opacity-50",
              type === option ? "border-teal-600 bg-teal-700 text-white shadow-sm dark:bg-teal-800"
                : "border-border bg-card text-muted-foreground hover:border-teal-600/40 hover:text-foreground")}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      {selection && (
        <div className="space-y-1.5 sm:max-w-sm">
          <Label htmlFor="beneficiary-audience-detail" className="text-xs font-bold">{detailLabel}</Label>
          <Select value={selectedId ?? ""} disabled={disabled || detailQuery.isLoading || !options?.length}
            onValueChange={value => onChange(selection.type === "mawasim" ? { type: "mawasim", seasonId: Number(value) } : { type: "program", programId: value })}>
            <SelectTrigger id="beneficiary-audience-detail" className="h-10 w-full rounded-xl bg-card">
              <SelectValue placeholder={detailQuery.isLoading ? "جاري التحميل…" : `اختر ${detailLabel}`} />
            </SelectTrigger>
            <SelectContent>{options?.map(option => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
          {detailQuery.isError && <p role="alert" className="text-xs text-destructive">تعذّر تحميل {type === "mawasim" ? "المواسم" : "البرامج المفعّلة"}.</p>}
          {detailQuery.isSuccess && !options?.length && <p className="text-xs text-muted-foreground">{type === "mawasim" ? "لا توجد مواسم متاحة." : "لا توجد برامج مفعّلة."}</p>}
        </div>
      )}
    </div>
  );
}
