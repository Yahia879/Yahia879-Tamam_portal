import { ProjectSearchSelect } from "@/components/ProjectSearchSelect";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { trpc } from "@/lib/trpc";
import type { BeneficiaryAudience } from "@shared/notificationRecipients";

export type BeneficiaryAudienceSelection = BeneficiaryAudience | { type: "project"; projectId: null };

export function BeneficiaryAudienceFilter({
  selection,
  onChange,
  canBrowseProjects,
  disabled,
}: {
  selection: BeneficiaryAudienceSelection | undefined;
  onChange: (selection: BeneficiaryAudienceSelection | undefined) => void;
  canBrowseProjects: boolean;
  disabled: boolean;
}) {
  const { data: programs = [], isError: programsError } = trpc.programs.getAll.useQuery();
  const isProjectSelected = selection?.type === "project";
  const { data: projects = [], isLoading: loadingProjects, isError: projectsError } =
    trpc.notifications.getBeneficiaryRecipientProjects.useQuery(undefined, {
      enabled: canBrowseProjects && isProjectSelected,
    });
  const value = selection?.type === "program" ? `program:${selection.programId}` : selection?.type ?? "all";

  function changeAudience(nextValue: string) {
    switch (nextValue) {
      case "all":
        onChange(undefined);
        break;
      case "mawasim":
      case "tamam_only":
        onChange({ type: nextValue });
        break;
      case "project":
        onChange({ type: "project", projectId: null });
        break;
      default:
        onChange({ type: "program", programId: nextValue.slice("program:".length) });
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="beneficiary-audience" className="text-xs font-semibold">البرنامج أو المشروع</Label>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select value={value} onValueChange={changeAudience} disabled={disabled} dir="rtl">
          <SelectTrigger id="beneficiary-audience" className="h-10 w-full rounded-xl border-border/70 sm:w-60">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">كل المسجلين في تمام</SelectItem>
            <SelectItem value="mawasim">مقدّمو طلبات مواسم</SelectItem>
            <SelectItem value="tamam_only">تمام فقط (دون طلبات مواسم)</SelectItem>
            {canBrowseProjects && <SelectItem value="project">حسب المشروع</SelectItem>}
            {programs.length > 0 && (
              <SelectGroup>
                <SelectLabel>برامج تمام</SelectLabel>
                {programs.map(program => (
                  <SelectItem key={program.id} value={`program:${program.id}`}>{program.name}</SelectItem>
                ))}
              </SelectGroup>
            )}
          </SelectContent>
        </Select>
        {isProjectSelected && canBrowseProjects && (
          <ProjectSearchSelect
            projects={projects}
            value={selection.projectId}
            onValueChange={id => onChange({ type: "project", projectId: id ? Number(id) : null })}
            disabled={disabled || projectsError}
            isLoading={loadingProjects}
            className="sm:max-w-xs"
            triggerClassName="h-10"
            allowClear
          />
        )}
      </div>
      {(programsError || (isProjectSelected && projectsError)) && (
        <p role="status" className="text-xs text-muted-foreground">
          {isProjectSelected && projectsError ? "تعذّر تحميل المشاريع." : "تعذّر تحميل برامج تمام."}
        </p>
      )}
    </div>
  );
}
