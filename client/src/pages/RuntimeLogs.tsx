import { useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { RUNTIME_LOG_PERMISSIONS_BY_VIEW, type RuntimeLogView } from "@shared/runtimeLogPermission";
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  BarChart3,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Copy,
  Cpu,
  Eye,
  Flame,
  Globe,
  Hash,
  History,
  Layers,
  Link2,
  Loader2,
  Monitor,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tag,
  Terminal,
  Timer,
  X,
} from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { historyActions, RuntimeHistoryDetails, RuntimeHistoryRows } from "@/components/RuntimeHistory";
import { trpc } from "@/lib/trpc";
import { RuntimeActorLabel } from "@/components/RuntimeActorLabel";
import type { RuntimeDiagnostics, RuntimeEnvironment } from "@shared/runtime-diagnostics";
import type { LogSource, RuntimeLogEntry } from "@shared/runtime-log";
import {
  mobileLogImportSchema,
  paginateRuntimeLogs,
  runtimeHistoryListInput,
  runtimeLogListInput,
  runtimeStatusClasses,
  type RuntimeHistoryEntry,
  type RuntimeHistoryListInput,
  type RuntimeLogListInput,
} from "@shared/runtime-log-view";

const sources = [
  {
    id: "all",
    label: "جميع المصادر",
    description: "كافة القنوات والأنظمة",
    icon: Layers,
    iconTone: "bg-primary/12 text-primary ring-primary/20",
  },
  {
    id: "backend",
    label: "الخادم",
    description: "الخدمات وواجهات API",
    icon: Server,
    iconTone: "bg-slate-500/12 text-slate-700 ring-slate-500/20 dark:bg-slate-400/15 dark:text-slate-200 dark:ring-slate-400/25",
  },
  {
    id: "web",
    label: "الويب",
    description: "بوابة المتصفح ولوحة التحكم",
    icon: Monitor,
    iconTone: "bg-sky-500/12 text-sky-700 ring-sky-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25",
  },
  {
    id: "mobile",
    label: "الموبايل",
    description: "تطبيق منارة للأجهزة الذكية",
    icon: Smartphone,
    iconTone: "bg-violet-500/12 text-violet-700 ring-violet-500/20 dark:bg-violet-400/15 dark:text-violet-300 dark:ring-violet-400/25",
  },
] as const;

const tabs = [
  { id: "action", label: "سجل الإجراءات", icon: Activity, activeIconTone: "text-primary" },
  { id: "exception", label: "سجل الاستثناءات", icon: ShieldAlert, activeIconTone: "text-rose-600 dark:text-rose-400" },
  { id: "history", label: "سجل التغييرات", icon: History, activeIconTone: "text-amber-600 dark:text-amber-400" },
  { id: "summary", label: "ملخّص الأخطاء المتكررة", icon: BarChart3, activeIconTone: "text-orange-600 dark:text-orange-400" },
] as const;

const periods = [
  { id: "all", label: "كل الفترات" },
  { id: "day", label: "آخر ٢٤ ساعة" },
  { id: "week", label: "آخر ٧ أيام" },
  { id: "month", label: "آخر ٣٠ يومًا" },
] as const;

const arabicNumber = new Intl.NumberFormat("ar-SA");
const dateAndTime = new Intl.DateTimeFormat("ar-SA", {
  dateStyle: "medium",
  timeStyle: "medium",
  calendar: "gregory",
  timeZone: "Asia/Riyadh",
});

function sourceLabel(source: LogSource) {
  return sources.find(item => item.id === source)?.label ?? source;
}

function SourcePill({ source }: { source: LogSource }) {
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

function Status({ entry }: { entry: RuntimeLogEntry }) {
  if (entry.status === undefined) {
    return <span className="text-muted-foreground/60">—</span>;
  }
  const tone =
    entry.status >= 500
      ? "bg-rose-500/12 text-rose-700 ring-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/30"
      : entry.status >= 400
        ? "bg-amber-500/12 text-amber-800 ring-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30"
        : entry.status >= 300
          ? "bg-sky-500/12 text-sky-700 ring-sky-500/25 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/30"
          : "bg-emerald-500/12 text-emerald-700 ring-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30";
  const dot =
    entry.status >= 500
      ? "bg-rose-500"
      : entry.status >= 400
        ? "bg-amber-500"
        : entry.status >= 300
          ? "bg-sky-500"
          : "bg-emerald-500";
  return (
    <span
      dir="ltr"
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums ring-1 ${tone}`}
    >
      <span className={`size-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {entry.status}
    </span>
  );
}

function Duration({ duration }: { duration?: number }) {
  if (duration === undefined) {
    return <span className="text-muted-foreground/60">—</span>;
  }
  const tone =
    duration >= 1500
      ? "text-rose-600 dark:text-rose-400 font-semibold"
      : duration >= 500
        ? "text-amber-700 dark:text-amber-300 font-medium"
        : "text-muted-foreground";
  return (
    <span className={`inline-flex items-center gap-1 tabular-nums ${tone}`}>
      <Timer className="size-3 shrink-0 opacity-75" aria-hidden="true" />
      <span>{arabicNumber.format(Math.round(duration))} مللي ثانية</span>
    </span>
  );
}

const entityLabels: Record<string, string> = {
  account: "حساب",
  category: "تصنيف",
  project: "مشروع",
  "boq-item": "بند كميات",
  contract: "عقد",
  payment: "دفعة",
  voucher: "سند قبض",
  mosque: "مسجد",
  attachment: "مرفق",
  request: "طلب",
  season: "موسم",
  "season-request": "طلب موسم",
  "season-grant": "تصريح تسجيل موسم",
  "season-exception": "طلب استثناء موسم",
  "disbursement-request": "طلب صرف",
  "disbursement-order": "أمر صرف",
};

const serviceLabels: Record<string, string> = {
  auth: "المصادقة",
  categories: "التصنيفات",
  reports: "التقارير",
  notifications: "الإشعارات",
  projects: "المشاريع",
  contracts: "العقود",
  mosques: "المساجد",
  requests: "الطلبات",
  mawasim: "مواسم",
  disbursements: "الصرف",
  uploads: "المرفقات",
  "project-surplus": "تسوية فائض المشروع",
  "web-app": "واجهة الويب",
  "mobile-app": "تطبيق الموبايل",
  server: "الخادم",
  api: "واجهة API",
};

const stageLabels: Record<string, string> = {
  execution: "التنفيذ",
  runtime: "وقت التشغيل",
  render: "عرض الواجهة",
  generation: "التوليد",
  database: "قاعدة البيانات",
  delivery: "الإرسال",
  "provider-response": "رد الخدمة",
  connection: "الاتصال",
  timeout: "انتهاء المهلة",
  response: "معالجة الاستجابة",
  upload: "رفع الملف",
  download: "تنزيل الملف",
  delete: "حذف الملف",
  session: "استعادة الجلسة",
  startup: "بدء التشغيل",
  "background-job": "مهمة خلفية",
  authentication: "المصادقة",
  authorization: "التحقق من الصلاحيات",
  validation: "التحقق من المدخلات",
};

function displayLogLabel(labels: Record<string, string>, key: string) {
  return Object.hasOwn(labels, key) ? labels[key] : key;
}

function TargetLabel({ target }: { target: NonNullable<RuntimeLogEntry["target"]> }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-primary/8 px-2 py-0.5 text-[11px] font-medium text-primary ring-1 ring-primary/15">
      <Tag className="size-2.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{displayLogLabel(entityLabels, target.entityType)}</span>
      {target.entityId && (
        <bdi dir="ltr" className="shrink-0 font-mono font-semibold tabular-nums">
          #{target.entityId}
        </bdi>
      )}
    </span>
  );
}

function Operation({ entry }: { entry: RuntimeLogEntry }) {
  const isError = entry.kind === "exception" || (entry.status !== undefined && entry.status >= 500);
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <bdi
          dir="ltr"
          className={`max-w-full break-all rounded-md px-2 py-0.5 font-mono text-xs font-semibold ring-1 ${
            isError
              ? "bg-rose-500/8 text-rose-800 ring-rose-500/20 dark:bg-rose-500/15 dark:text-rose-200 dark:ring-rose-400/25"
              : "bg-muted/70 text-foreground ring-border/70"
          }`}
        >
          {entry.operation}
        </bdi>
        {entry.fatal && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
            حرج
          </span>
        )}
      </div>
      {(entry.code || entry.target || entry.failureContext) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {entry.code && (
            <span className="inline-flex max-w-full items-center rounded-md bg-rose-500/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-rose-700 dark:text-rose-300">
              <bdi dir="ltr" className="break-all">{entry.code}</bdi>
            </span>
          )}
          {entry.target && <TargetLabel target={entry.target} />}
          {entry.failureContext && (
            <span className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-800 dark:text-amber-300">
              <span>{displayLogLabel(serviceLabels, entry.failureContext.service)}</span>
              <span className="opacity-50">·</span>
              <span>{displayLogLabel(stageLabels, entry.failureContext.stage)}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function exportPage(
  entries: readonly unknown[],
  source: RuntimeLogListInput["source"],
  kind: Exclude<RuntimeLogView, "summary">,
) {
  const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `manara-${source}-${kind}-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const diagnosticFields: Array<[keyof RuntimeEnvironment, string]> = [
  ["deviceType", "نوع الجهاز"],
  ["deviceModel", "طراز الجهاز"],
  ["manufacturer", "الشركة المصنّعة"],
  ["os", "نظام التشغيل"],
  ["osVersion", "إصدار النظام"],
  ["browser", "المتصفح"],
  ["browserVersion", "إصدار المتصفح"],
  ["runtime", "بيئة التشغيل"],
  ["runtimeVersion", "إصدار بيئة التشغيل"],
  ["appVersion", "إصدار التطبيق"],
  ["architecture", "معمارية المعالج"],
  ["cpuCores", "الأنوية المتاحة"],
  ["memoryGB", "الذاكرة التقريبية (GB)"],
];

function EnvironmentDetails({
  title,
  values,
  icon: Icon,
}: {
  title: string;
  values?: RuntimeEnvironment;
  icon: typeof Cpu;
}) {
  if (!values) return null;
  const visibleFields = diagnosticFields.filter(([key]) => values[key] !== undefined);
  if (!visibleFields.length) return null;
  return (
    <section className="space-y-2.5">
      <div className="flex items-center gap-2">
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
      </div>
      <dl className="grid gap-2 rounded-xl border border-border/70 bg-muted/25 p-2.5 sm:grid-cols-2 sm:p-3">
        {visibleFields.map(([key, label]) => (
          <div key={key} className="min-w-0 rounded-lg bg-background/70 px-3 py-2 text-sm ring-1 ring-border/50">
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 break-words font-medium text-foreground">
              <bdi>{values[key]}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ExceptionDiagnostics({ diagnostic }: { diagnostic: RuntimeDiagnostics }) {
  const [copiedStack, setCopiedStack] = useState(false);

  const stackText = diagnostic.stack
    ?.map(frame =>
      [
        frame.functionName ? frame.functionName + " " : "",
        frame.file,
        ":",
        frame.line,
        frame.column === undefined ? "" : ":" + frame.column,
      ].join(""),
    )
    .join("\n");

  async function copyStack() {
    if (!stackText) return;
    try {
      await navigator.clipboard.writeText(stackText);
      setCopiedStack(true);
      toast.success("تم نسخ تتبّع الخطأ");
      setTimeout(() => setCopiedStack(false), 1800);
    } catch {
      toast.error("تعذّر نسخ تتبّع الخطأ");
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      <EnvironmentDetails title="الجهاز وبيئة التشغيل" values={diagnostic.environment} icon={Cpu} />
      <EnvironmentDetails title="المتصفح المتصل بالخادم" values={diagnostic.clientEnvironment} icon={Globe} />
      {diagnostic.stack?.length ? (
        <section className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400">
                <Terminal className="size-3.5" aria-hidden="true" />
              </span>
              <h3 className="text-sm font-bold text-foreground">
                تتبّع الخطأ (Stack Trace)
                <span className="ms-1.5 inline-block rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {arabicNumber.format(diagnostic.stack.length)} إطار
                </span>
              </h3>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => void copyStack()}
            >
              {copiedStack ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
              {copiedStack ? "تم النسخ" : "نسخ التتبّع"}
            </Button>
          </div>
          <div
            dir="ltr"
            className="w-full max-w-full overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200 shadow-inner sm:p-3.5 sm:text-xs"
          >
            {diagnostic.stack.map((frame, index) => (
              <div
                key={index}
                className="flex gap-2.5 rounded px-1 py-0.5 transition-colors hover:bg-white/5 sm:gap-3 sm:px-1.5"
              >
                <span className="w-5 shrink-0 select-none text-right text-slate-500 tabular-nums sm:w-6">
                  {index + 1}
                </span>
                <span className="min-w-0 break-all">
                  {frame.functionName && (
                    <span className="font-semibold text-teal-300">{frame.functionName} </span>
                  )}
                  <span className="text-slate-300">{frame.file}</span>
                  <span className="text-amber-300">
                    :{frame.line}
                    {frame.column === undefined ? "" : `:${frame.column}`}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Details({ entry }: { entry: RuntimeLogEntry }) {
  async function copyValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`تم نسخ ${label}`);
    } catch {
      toast.error("تعذّر النسخ إلى الحافظة");
    }
  }

  const fields: Array<[string, ReactNode, boolean?]> = [
    ["المصدر", <SourcePill source={entry.source} />],
    [
      "التاريخ والوقت",
      <span className="inline-flex flex-wrap items-center gap-1.5 text-xs sm:text-sm">
        <Clock className="size-3.5 shrink-0 text-muted-foreground" />
        <span>{dateAndTime.format(entry.timestamp)}</span>
      </span>,
    ],
    ["حالة الاستجابة", <Status entry={entry} />],
    ["مدة التنفيذ", <Duration duration={entry.durationMs} />],
  ];
  if (entry.code) {
    fields.push([
      "رمز الاستثناء",
      <bdi
        dir="ltr"
        className="inline-block max-w-full break-all rounded-md bg-rose-500/10 px-2 py-0.5 font-mono text-xs font-semibold text-rose-700 dark:text-rose-300"
      >
        {entry.code}
      </bdi>,
    ]);
  }
  if (entry.userId !== undefined) {
    fields.push(["الحساب", <RuntimeActorLabel name={entry.actorName} id={entry.userId} />]);
  }
  if (entry.userRole) {
    fields.push([
      "دور الحساب",
      <bdi className="inline-block rounded-md bg-muted px-2 py-0.5 text-xs font-medium">{entry.userRole}</bdi>,
    ]);
  }
  if (entry.target) {
    fields.push(["السجل المتأثر", <TargetLabel target={entry.target} />]);
  }
  if (entry.failureContext) {
    const { service, stage } = entry.failureContext;
    fields.push(["الخدمة", <bdi>{displayLogLabel(serviceLabels, service)}</bdi>]);
    fields.push(["مرحلة الخطأ", displayLogLabel(stageLabels, stage)]);
  }
  if (entry.diagnostic?.errorType) {
    fields.push(["فئة الخطأ", <bdi dir="ltr" className="break-all font-mono text-xs">{entry.diagnostic.errorType}</bdi>]);
  }
  if (entry.diagnostic?.systemCode) {
    fields.push(["رمز النظام", <bdi dir="ltr" className="break-all font-mono text-xs">{entry.diagnostic.systemCode}</bdi>]);
  }
  if (entry.line !== undefined) {
    fields.push(["سطر الخطأ", arabicNumber.format(entry.line)]);
  }
  if (entry.column !== undefined) {
    fields.push(["عمود الخطأ", arabicNumber.format(entry.column)]);
  }
  if (entry.fatal) {
    fields.push([
      "خطورة الاستثناء",
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-semibold text-white">
        خطأ أوقف التطبيق
      </span>,
    ]);
  }
  if (entry.requestId) {
    fields.push([
      "معرّف الطلب",
      <div className="flex flex-wrap items-center gap-1.5">
        <bdi dir="ltr" className="max-w-full break-all rounded-md bg-muted px-2 py-0.5 font-mono text-[11px]">
          {entry.requestId}
        </bdi>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-primary"
          onClick={() => void copyValue(entry.requestId!, "معرّف الطلب")}
        >
          <Copy className="size-3" aria-hidden="true" />
          نسخ
        </Button>
      </div>,
      true,
    ]);
  }

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pe-1">
      <div className="rounded-xl border border-border/70 bg-gradient-to-l from-primary/[0.07] via-muted/35 to-muted/15 p-3 sm:p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">العملية المسجّلة</span>
            <div>
              <bdi dir="ltr" className="break-all font-mono text-xs font-bold text-foreground sm:text-sm">
                {entry.operation}
              </bdi>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground hover:text-primary"
            onClick={() => void copyValue(entry.operation, "اسم العملية")}
          >
            <Copy className="size-3.5" aria-hidden="true" />
            نسخ
          </Button>
        </div>
      </div>

      <dl className="grid gap-2 sm:grid-cols-2 sm:gap-2.5">
        {fields.map(([label, value, fullWidth]) => (
          <div
            key={label}
            className={`min-w-0 rounded-xl border border-border/65 bg-muted/20 px-3 py-2.5 text-sm sm:px-3.5 ${
              fullWidth ? "sm:col-span-2" : ""
            }`}
          >
            <dt className="text-[11px] font-medium text-muted-foreground">{label}</dt>
            <dd className="mt-1 min-w-0 break-words font-medium text-foreground">{value}</dd>
          </div>
        ))}
      </dl>

      {entry.diagnostic && <ExceptionDiagnostics diagnostic={entry.diagnostic} />}
    </div>
  );
}

export default function RuntimeLogs() {
  const { user } = useAuth();
  const { data: permissions } = trpc.permissions.getUserPermissions.useQuery(
    { userId: user?.id ?? 0 },
    { enabled: !!user },
  );
  const visibleTabs = tabs.filter(tab => permissions?.includes(RUNTIME_LOG_PERMISSIONS_BY_VIEW[tab.id]));
  const [chosenView, setView] = useState<RuntimeLogView>("action");
  const view = visibleTabs.some(tab => tab.id === chosenView) ? chosenView : visibleTabs[0]?.id;
  const isSummary = view === "summary";
  const isRuntimeList = view === "action" || view === "exception";
  const [historyAction, setHistoryAction] = useState<RuntimeHistoryListInput["action"]>("all");
  const [input, setInput] = useState<Omit<RuntimeLogListInput, "kind">>({
    source: "all",
    search: "",
    period: "all",
    page: 1,
  });
  const source = input.source;
  const isHistory = view === "history";
  const [selectedChange, setSelectedChange] = useState<RuntimeHistoryEntry | null>(null);
  const [searchDraft, setSearchDraft] = useState("");
  const [actorDraft, setActorDraft] = useState("");
  const [serviceDraft, setServiceDraft] = useState("");
  const [selectedEntry, setSelectedEntry] = useState<RuntimeLogEntry | null>(null);
  const selectedRequestId = selectedEntry?.requestId;
  const changeRequestId = selectedChange?.requestId;
  const canShowEntry = !!selectedEntry && !!permissions?.includes(RUNTIME_LOG_PERMISSIONS_BY_VIEW[selectedEntry.kind]);
  const canShowChange = !!selectedChange && !!permissions?.includes(RUNTIME_LOG_PERMISSIONS_BY_VIEW.history);
  const [mobileEntries, setMobileEntries] = useState<RuntimeLogEntry[] | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState("");

  const isImported = isRuntimeList && source === "mobile" && mobileEntries !== null;
  const runtimeInput = { ...input, kind: view === "exception" ? "exception" : "action" } as const;
  const runtime = trpc.runtimeLogs.list.useQuery(runtimeInput, {
    enabled: isRuntimeList && !isImported,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const { service, statusClass, ...historyInput } = input;
  const history = trpc.runtimeLogs.history.useQuery(
    { ...historyInput, action: historyAction, table: "" },
    {
      enabled: isHistory,
      refetchOnWindowFocus: false,
      retry: false,
    },
  );
  const summary = trpc.runtimeLogs.exceptionSummary.useQuery(undefined, {
    enabled: isSummary,
    refetchOnWindowFocus: false,
    refetchInterval: isSummary
      ? query => (query.state.data?.state === "pending" ? 2000 : 60_000)
      : false,
    retry: false,
  });

  const activeQuery = isSummary ? summary : isHistory ? history : runtime;
  const runtimeSnapshot = isImported ? paginateRuntimeLogs(mobileEntries ?? [], runtimeInput) : runtime.data;
  const snapshot = isHistory ? history.data : runtimeSnapshot;
  const loading = !isImported && activeQuery.isFetching;
  const loadFailed = !isImported && activeQuery.isError;
  const visible = runtimeSnapshot?.entries ?? [];
  const visibleChanges = history.data?.entries ?? [];
  const exportEntries = isHistory ? visibleChanges : visible;
  const page = snapshot?.page ?? input.page;
  const pageCount = snapshot?.pageCount ?? 1;
  const canExport = exportEntries.length > 0 && !loading && !loadFailed;

  const hasActiveFilters = Boolean(
    input.search ||
      input.userId !== undefined ||
      input.period !== "all" ||
      (!isHistory && (service || statusClass)) ||
      (isHistory && historyAction !== "all"),
  );

  const activeTabMeta = tabs.find(tab => tab.id === view);
  const activeSourceMeta = sources.find(item => item.id === source);
  const activePeriodMeta = periods.find(item => item.id === input.period);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const digits = actorDraft
      .trim()
      .replace(/[٠-٩۰-۹]/g, digit => String("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹".indexOf(digit) % 10));
    const userId = digits ? Number(digits) : undefined;
    if (digits && (!/^\d+$/.test(digits) || !runtimeLogListInput.shape.userId.safeParse(userId).success)) {
      toast.error("أدخل رقم حساب صحيحًا.");
      return;
    }
    const serviceText = serviceDraft.trim();
    const serviceId = Object.entries(serviceLabels).find(([, label]) => label === serviceText)?.[0] ?? serviceText;
    setInput(current => ({
      ...current,
      search: searchDraft.trim(),
      userId,
      service: isHistory ? current.service : serviceId || undefined,
      page: 1,
    }));
  }

  function resetSearch() {
    setSearchDraft("");
    setActorDraft("");
    setServiceDraft("");
    setHistoryAction("all");
    setInput(current => ({
      ...current,
      search: "",
      userId: undefined,
      service: undefined,
      statusClass: undefined,
      period: "all",
      page: 1,
    }));
  }

  function traceRequest(requestId: string) {
    resetSearch();
    setHistoryAction("all");
    setInput(current => ({ ...current, requestId, source: "all", period: "all", page: 1 }));
    setSelectedChange(null);
    setSelectedEntry(null);
  }

  function refresh() {
    if (view && !isImported) void activeQuery.refetch();
  }

  function importMobile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const result = mobileLogImportSchema.parse(JSON.parse(importText));
      setMobileEntries(result.entries);
      setInput(current => ({ ...current, page: 1 }));
      setImportOpen(false);
      setImportText("");
      setImportError("");
      toast.success("تم استيراد سجل الموبايل بنجاح");
    } catch {
      setImportError("تعذّر قراءة السجل. انسخ سجل التشخيص كاملًا من تطبيق منارة.");
    }
  }

  const summaryGroups = summary.data?.state === "ready" ? summary.data.groups : [];
  const summaryMaxCount = summaryGroups.reduce((max, group) => Math.max(max, group.count), 0);
  const summaryTotalOccurrences = summaryGroups.reduce((sum, group) => sum + group.count, 0);

  return (
    <DashboardLayout>
      <section
        aria-labelledby="runtime-logs-title"
        dir="rtl"
        className="mx-auto w-full min-w-0 max-w-7xl space-y-4 overflow-x-clip pb-8 sm:space-y-5"
      >
        {/* Luxury Executive Hero Header */}
        <header className="gradient-hero relative overflow-hidden rounded-2xl border border-white/15 p-4 text-white shadow-lg sm:p-6">
          <div className="islamic-pattern pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
          <div
            className="pointer-events-none absolute -top-20 -left-20 size-64 rounded-full bg-white/10 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-24 right-1/4 size-56 rounded-full bg-amber-300/15 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3 sm:gap-4">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/15 text-white shadow-inner ring-1 ring-white/25 backdrop-blur-md sm:size-15">
                <Activity className="size-5 sm:size-7" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h1 id="runtime-logs-title" className="text-xl font-extrabold tracking-tight sm:text-3xl">
                  سجل النظام
                </h1>
                <p className="max-w-2xl text-xs leading-relaxed text-white/85 sm:text-sm">
                  متابعة مركزية شاملة للإجراءات والاستثناءات وتغييرات قاعدة البيانات عبر الخادم والويب وتطبيق الموبايل
                </p>
              </div>
            </div>

            <div className="flex w-full items-center gap-2 sm:w-auto sm:flex-wrap lg:self-center">
              {view && !isImported && (
                <Button
                  variant="ghost"
                  onClick={refresh}
                  disabled={loading}
                  className="h-10 flex-1 gap-2 rounded-xl border border-white/25 bg-white/12 px-3.5 text-xs font-semibold text-white backdrop-blur-sm transition-all hover:bg-white/22 hover:text-white sm:flex-none sm:px-4 sm:text-sm"
                >
                  <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
                  <span>تحديث</span>
                </Button>
              )}
              {view && view !== "summary" && (
                <Button
                  onClick={() => exportPage(exportEntries, source, view)}
                  disabled={!canExport}
                  className="h-10 flex-1 gap-2 rounded-xl bg-white px-3.5 text-xs font-bold text-teal-900 shadow-sm transition-all hover:bg-white/90 disabled:opacity-50 sm:flex-none sm:px-4 sm:text-sm"
                >
                  <ArrowDownToLine className="size-4" aria-hidden="true" />
                  <span>تصدير الصفحة</span>
                </Button>
              )}
            </div>
          </div>

          {/* Subtle Live Status Strip */}
          {view && (
            <div className="relative z-10 mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/15 pt-3.5 text-[11px] text-white/90 sm:mt-5 sm:gap-2 sm:pt-4 sm:text-xs">
              {activeTabMeta && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/15 px-2.5 py-1 font-medium backdrop-blur-xs">
                  <activeTabMeta.icon className="size-3.5 shrink-0 text-amber-200" aria-hidden="true" />
                  <span>{activeTabMeta.label}</span>
                </span>
              )}
              {!isSummary && activeSourceMeta && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/15 px-2.5 py-1 font-medium backdrop-blur-xs">
                  <activeSourceMeta.icon className="size-3.5 shrink-0 text-teal-200" aria-hidden="true" />
                  <span>المصدر: {activeSourceMeta.label}</span>
                </span>
              )}
              {!isSummary && activePeriodMeta && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/15 px-2.5 py-1 font-medium backdrop-blur-xs">
                  <CalendarClock className="size-3.5 shrink-0 text-sky-200" aria-hidden="true" />
                  <span>{activePeriodMeta.label}</span>
                </span>
              )}
            </div>
          )}
        </header>

        {/* Source Selector Cards */}
        {view && !isSummary && (
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4" role="group" aria-label="مصدر السجل">
            {sources.map(({ id, label, description, icon: Icon, iconTone }) => {
              const active = source === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setInput(current => ({ ...current, source: id, page: 1 }))}
                  className={`group relative flex flex-col items-start gap-2 rounded-2xl border p-3 text-right transition-all duration-200 sm:flex-row sm:items-center sm:gap-3.5 sm:p-4 ${
                    active
                      ? "border-primary bg-primary/[0.06] shadow-md shadow-primary/10 ring-1 ring-primary/30 dark:bg-primary/[0.14]"
                      : "border-border/80 bg-card hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                  }`}
                >
                  <div
                    className={`grid size-9 shrink-0 place-items-center rounded-xl ring-1 transition-transform duration-200 group-hover:scale-105 sm:size-11 ${
                      active ? "bg-primary text-primary-foreground ring-primary/30 shadow-sm" : iconTone
                    }`}
                  >
                    <Icon className="size-4 sm:size-5" aria-hidden="true" />
                  </div>
                  <div className="w-full min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`truncate text-xs font-bold sm:text-sm ${active ? "text-primary" : "text-foreground"}`}>
                        {label}
                      </span>
                      {active && (
                        <span
                          className="absolute top-3 end-3 size-2 shrink-0 rounded-full bg-primary shadow-[0_0_8px_var(--primary)] sm:static"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Main Content Card */}
        <Card className="gap-0 overflow-hidden rounded-2xl border-border/80 py-0 shadow-sm">
          {/* Segmented Navigation Bar */}
          <div className="flex flex-col gap-2.5 border-b border-border/70 bg-muted/25 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-3">
            <div
              className="grid w-full grid-cols-2 gap-1.5 rounded-xl bg-muted/80 p-1 ring-1 ring-border/60 sm:flex sm:w-auto sm:flex-wrap sm:items-center"
              role="group"
              aria-label="نوع السجل"
            >
              {visibleTabs.map(({ id, label, icon: Icon, activeIconTone }) => {
                const active = view === id;
                return (
                  <Button
                    key={id}
                    variant="ghost"
                    size="sm"
                    aria-pressed={active}
                    className={`h-auto min-h-9 justify-center gap-1.5 rounded-lg px-2.5 py-2 text-center text-xs font-semibold leading-snug whitespace-normal transition-all sm:h-9 sm:justify-start sm:gap-2 sm:px-3.5 sm:py-0 sm:whitespace-nowrap sm:text-sm ${
                      active
                        ? "bg-background text-foreground shadow-sm ring-1 ring-border/70 hover:bg-background"
                        : "text-muted-foreground hover:bg-background/50 hover:text-foreground"
                    }`}
                    onClick={() => {
                      setView(id);
                      setInput(current => ({ ...current, page: 1 }));
                    }}
                  >
                    <Icon className={`size-4 shrink-0 ${active ? activeIconTone : ""}`} aria-hidden="true" />
                    <span>{label}</span>
                  </Button>
                );
              })}
            </div>

            {(isRuntimeList && source === "mobile" && !isImported) || isImported ? (
              <div className="flex w-full items-center gap-2 sm:w-auto">
                {isRuntimeList && source === "mobile" && !isImported && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 w-full justify-center gap-1.5 rounded-xl border-violet-500/30 bg-violet-500/8 text-xs font-semibold text-violet-700 hover:bg-violet-500/15 dark:text-violet-300 sm:w-auto"
                    onClick={() => {
                      setImportError("");
                      setImportOpen(true);
                    }}
                  >
                    <ClipboardPaste className="size-3.5" aria-hidden="true" />
                    <span>استيراد سجل محلي</span>
                  </Button>
                )}
                {isImported && (
                  <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200 sm:w-auto sm:py-1">
                    <span>عرض سجل موبايل مستورد محليًا</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 shrink-0 rounded-lg px-2 text-xs text-amber-900 hover:bg-amber-500/20 dark:text-amber-100"
                      onClick={() => {
                        setMobileEntries(null);
                        setInput(current => ({ ...current, page: 1 }));
                      }}
                    >
                      إزالة
                    </Button>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Repeated Errors Summary Tab */}
          {isSummary && (
            <section className="space-y-4 p-4 sm:space-y-5 sm:p-6" aria-labelledby="exception-summary-title">
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-orange-500/12 text-orange-600 ring-1 ring-orange-500/20 dark:text-orange-400">
                    <Flame className="size-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 id="exception-summary-title" className="text-base font-bold text-foreground sm:text-lg">
                      الأخطاء المتكررة خلال آخر ٢٤ ساعة
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      أكثر ١٠ مجموعات استثناءات تكرارًا عبر جميع المصادر
                    </p>
                  </div>
                </div>
                {summary.data?.state === "ready" && (
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-[11px] text-muted-foreground sm:text-xs">
                    <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>آخر تحديث: <time>{dateAndTime.format(summary.data.generatedAt)}</time></span>
                  </span>
                )}
              </div>

              {summary.isError || summary.data?.state === "unavailable" ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-500/25 bg-rose-500/[0.04] px-6 py-12 text-center">
                  <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400">
                    <AlertTriangle className="size-6" aria-hidden="true" />
                  </div>
                  <p className="font-bold text-foreground">تعذّر تحميل ملخّص الأخطاء</p>
                  <p className="mt-1 text-xs text-muted-foreground">تحقّق من اتصال قاعدة البيانات ثم أعد المحاولة.</p>
                  <Button variant="outline" size="sm" className="mt-4 gap-1.5 rounded-xl" onClick={refresh}>
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    إعادة المحاولة
                  </Button>
                </div>
              ) : summary.data?.state === "ready" ? (
                <div className="space-y-4">
                  {summaryGroups.length > 0 && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
                      <div className="rounded-xl border border-border/70 bg-muted/25 p-3 sm:p-3.5">
                        <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">المجموعات المرصودة</p>
                        <p className="mt-1 text-xl font-extrabold text-foreground tabular-nums sm:text-2xl">
                          {arabicNumber.format(summaryGroups.length)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border/70 bg-muted/25 p-3 sm:p-3.5">
                        <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">إجمالي التكرارات</p>
                        <p className="mt-1 text-xl font-extrabold text-orange-600 tabular-nums dark:text-orange-400 sm:text-2xl">
                          {arabicNumber.format(summaryTotalOccurrences)}
                        </p>
                      </div>
                      <div className="col-span-2 rounded-xl border border-border/70 bg-muted/25 p-3 sm:col-span-1 sm:p-3.5">
                        <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">أعلى تكرار لمجموعة واحدة</p>
                        <p className="mt-1 text-xl font-extrabold text-rose-600 tabular-nums dark:text-rose-400 sm:text-2xl">
                          {arabicNumber.format(summaryMaxCount)}
                        </p>
                      </div>
                    </div>
                  )}

                  {summary.data.truncated && (
                    <div className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/8 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
                      <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                      <span>الملخّص مبني على عيّنة أحدث ٥٬٠٠٠ استثناء مسجّل.</span>
                    </div>
                  )}

                  {summaryGroups.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] px-6 py-14 text-center">
                      <div className="mb-3 grid size-14 place-items-center rounded-2xl bg-emerald-500/12 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                        <ShieldCheck className="size-7" aria-hidden="true" />
                      </div>
                      <p className="text-base font-bold text-foreground">لا توجد أخطاء متكررة في الملخّص</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        النظام يعمل باستقرار خلال آخر ٢٤ ساعة دون استثناءات متكررة.
                      </p>
                    </div>
                  ) : (
                    <ul className="space-y-3">
                      {summaryGroups.map((group, index) => {
                        const pct = summaryMaxCount > 0 ? Math.max(8, Math.round((group.count / summaryMaxCount) * 100)) : 100;
                        const rankBadge =
                          index === 0
                            ? "bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300"
                            : index === 1
                              ? "bg-orange-500/15 text-orange-700 ring-orange-500/30 dark:text-orange-300"
                              : index === 2
                                ? "bg-amber-500/15 text-amber-800 ring-amber-500/30 dark:text-amber-300"
                                : "bg-muted text-muted-foreground ring-border";
                        return (
                          <li
                            key={JSON.stringify([
                              group.source,
                              group.service,
                              group.operation,
                              group.stage,
                              group.code,
                              group.systemCode,
                              group.status,
                            ])}
                            className="rounded-xl border border-border/75 bg-card p-3.5 transition-all hover:border-primary/35 hover:shadow-sm sm:p-4"
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:gap-3">
                                <span
                                  className={`grid size-7 shrink-0 place-items-center rounded-lg text-xs font-extrabold tabular-nums ring-1 sm:size-8 ${rankBadge}`}
                                >
                                  {arabicNumber.format(index + 1)}
                                </span>
                                <div className="min-w-0 flex-1 space-y-2">
                                  <bdi
                                    dir="ltr"
                                    className="inline-block max-w-full break-all rounded-md bg-muted/75 px-2 py-0.5 font-mono text-xs font-bold text-foreground ring-1 ring-border/70"
                                  >
                                    {group.operation}
                                  </bdi>
                                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                    <SourcePill source={group.source} />
                                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                                      {displayLogLabel(serviceLabels, group.service)}
                                    </span>
                                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                                      {displayLogLabel(stageLabels, group.stage)}
                                    </span>
                                    {(group.systemCode ?? group.code) && (
                                      <span className="max-w-full break-all rounded-full bg-rose-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-rose-700 dark:text-rose-300">
                                        <bdi dir="ltr">{group.systemCode ?? group.code}</bdi>
                                      </span>
                                    )}
                                    {group.status !== null && (
                                      <span
                                        dir="ltr"
                                        className="rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-300"
                                      >
                                        {group.status}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5 sm:w-auto sm:flex-col sm:items-end sm:border-0 sm:pt-0 sm:text-left">
                                <Badge className="rounded-full bg-rose-500/12 px-3 py-1 text-xs font-bold text-rose-700 ring-1 ring-rose-500/25 hover:bg-rose-500/15 dark:text-rose-300">
                                  {arabicNumber.format(group.count)} مرة
                                </Badge>
                                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                  <Clock className="size-3 shrink-0" aria-hidden="true" />
                                  <span>آخر ظهور: <time>{dateAndTime.format(group.lastSeen)}</time></span>
                                </span>
                              </div>
                            </div>

                            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                              <div
                                className="h-full rounded-full bg-gradient-to-l from-rose-500 via-orange-500 to-amber-400 transition-all duration-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : (
                <div
                  role="status"
                  className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border/60 bg-muted/20 py-14 text-center"
                >
                  <Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" />
                  <p className="text-sm font-medium text-muted-foreground">جارٍ إعداد ملخّص الأخطاء المتكررة…</p>
                </div>
              )}
            </section>
          )}

          {/* Action / Exception / Change History Views */}
          {view && !isSummary && (
            <>
              {/* Active Request Trace Banner */}
              {input.requestId && (
                <div className="flex flex-col gap-3 border-b border-primary/20 bg-primary/[0.06] px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
                    <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
                      <Link2 className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-primary">وضع تتبّع الطلب نشط</span>
                        <bdi
                          dir="ltr"
                          className="max-w-full break-all rounded-md bg-background/90 px-2 py-0.5 font-mono text-xs font-semibold text-foreground ring-1 ring-primary/25"
                        >
                          {input.requestId}
                        </bdi>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        يمكنك التنقّل بين تبويبات الإجراءات والاستثناءات والتغييرات لمتابعة نفس الطلب.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 w-full shrink-0 gap-1.5 rounded-lg border-primary/30 text-xs font-semibold text-primary hover:bg-primary/10 sm:w-auto"
                    onClick={() => setInput(current => ({ ...current, requestId: undefined, page: 1 }))}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                    إنهاء التتبّع
                  </Button>
                </div>
              )}

              {/* Structured RTL Filter Toolbar */}
              <div className="space-y-3 border-b border-border/70 bg-muted/15 p-3.5 sm:px-6 sm:py-4">
                <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center">
                  <form
                    onSubmit={applySearch}
                    className="grid w-full grid-cols-2 gap-2 sm:flex sm:flex-1 sm:flex-wrap sm:items-center"
                  >
                    <div className="relative col-span-2 sm:min-w-56 sm:flex-1">
                      <Search
                        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        aria-label="البحث في السجل"
                        placeholder={
                          isHistory
                            ? "الجدول أو رقم السجل أو معرّف الطلب…"
                            : "العملية أو رمز الخطأ أو معرّف الطلب…"
                        }
                        className="h-10 rounded-xl bg-background ps-9 pe-8 text-sm shadow-2xs"
                        maxLength={120}
                        value={searchDraft}
                        onChange={event => setSearchDraft(event.target.value)}
                      />
                      {searchDraft && (
                        <button
                          type="button"
                          aria-label="مسح نص البحث"
                          onClick={() => setSearchDraft("")}
                          className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="relative col-span-1 sm:w-36">
                      <Hash
                        className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        aria-label="معرّف الحساب"
                        placeholder="رقم الحساب"
                        inputMode="numeric"
                        maxLength={16}
                        className="h-10 rounded-xl bg-background ps-8 text-sm shadow-2xs"
                        value={actorDraft}
                        onChange={event => setActorDraft(event.target.value)}
                      />
                    </div>

                    {!isHistory && (
                      <div className="relative col-span-1 sm:w-44">
                        <Layers
                          className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <Input
                          aria-label="الخدمة"
                          placeholder="الخدمة"
                          list="runtime-log-services"
                          maxLength={64}
                          className="h-10 rounded-xl bg-background ps-8 text-sm shadow-2xs"
                          value={serviceDraft}
                          onChange={event => setServiceDraft(event.target.value)}
                        />
                        <datalist id="runtime-log-services">
                          {Object.entries(serviceLabels).map(([id, label]) => (
                            <option key={id} value={id}>
                              {label}
                            </option>
                          ))}
                        </datalist>
                      </div>
                    )}

                    <Button
                      type="submit"
                      className={`h-10 w-full gap-1.5 rounded-xl px-4 text-sm font-semibold shadow-2xs sm:w-auto ${
                        isHistory ? "col-span-1" : "col-span-2"
                      }`}
                    >
                      <Search className="size-4" aria-hidden="true" />
                      <span>بحث</span>
                    </Button>
                  </form>

                  <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
                    {!isHistory && (
                      <Select
                        value={statusClass ?? "all"}
                        onValueChange={value => {
                          const selected = runtimeLogListInput.shape.statusClass.safeParse(
                            value === "all" ? undefined : value,
                          );
                          if (selected.success) {
                            setInput(current => ({ ...current, statusClass: selected.data, page: 1 }));
                          }
                        }}
                      >
                        <SelectTrigger
                          aria-label="حالة الاستجابة"
                          className="h-10 w-full min-w-0 rounded-xl bg-background text-xs shadow-2xs sm:w-44 sm:text-sm"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent dir="rtl">
                          <SelectItem value="all">كل حالات الاستجابة</SelectItem>
                          {runtimeStatusClasses.map(status => (
                            <SelectItem key={status} value={status}>
                              {status === "none" ? "بلا حالة استجابة" : <bdi dir="ltr">{status}</bdi>}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}

                    {isHistory && (
                      <Select
                        value={historyAction}
                        onValueChange={action => {
                          const selected = runtimeHistoryListInput.shape.action.safeParse(action);
                          if (selected.success) {
                            setHistoryAction(selected.data);
                            setInput(current => ({ ...current, page: 1 }));
                          }
                        }}
                      >
                        <SelectTrigger
                          aria-label="نوع التغيير"
                          className="h-10 w-full min-w-0 rounded-xl bg-background text-xs shadow-2xs sm:w-40 sm:text-sm"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent dir="rtl">
                          <SelectItem value="all">كل التغييرات</SelectItem>
                          {historyActions.map(action => (
                            <SelectItem key={action.id} value={action.id}>
                              {action.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}

                    <Select
                      value={input.period}
                      onValueChange={period => {
                        const selected = runtimeLogListInput.shape.period.safeParse(period);
                        if (selected.success) setInput(current => ({ ...current, period: selected.data, page: 1 }));
                      }}
                    >
                      <SelectTrigger
                        aria-label="الفترة الزمنية"
                        className="h-10 w-full min-w-0 rounded-xl bg-background text-xs shadow-2xs sm:w-40 sm:text-sm"
                      >
                        <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        {periods.map(period => (
                          <SelectItem key={period.id} value={period.id}>
                            {period.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Active Filter Chips */}
                {hasActiveFilters && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs sm:gap-2">
                    <span className="font-medium text-muted-foreground">الفلاتر النشطة:</span>
                    {input.search && (
                      <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary ring-1 ring-primary/20">
                        <span className="truncate">بحث: {input.search}</span>
                        <button
                          type="button"
                          aria-label="إزالة فلتر البحث"
                          onClick={() => {
                            setSearchDraft("");
                            setInput(current => ({ ...current, search: "", page: 1 }));
                          }}
                          className="shrink-0 rounded-full p-0.5 hover:bg-primary/20"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    )}
                    {input.userId !== undefined && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary ring-1 ring-primary/20">
                        <span>الحساب: #{arabicNumber.format(input.userId)}</span>
                        <button
                          type="button"
                          aria-label="إزالة فلتر الحساب"
                          onClick={() => {
                            setActorDraft("");
                            setInput(current => ({ ...current, userId: undefined, page: 1 }));
                          }}
                          className="shrink-0 rounded-full p-0.5 hover:bg-primary/20"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    )}
                    {!isHistory && service && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary ring-1 ring-primary/20">
                        <span>الخدمة: {displayLogLabel(serviceLabels, service)}</span>
                        <button
                          type="button"
                          aria-label="إزالة فلتر الخدمة"
                          onClick={() => {
                            setServiceDraft("");
                            setInput(current => ({ ...current, service: undefined, page: 1 }));
                          }}
                          className="shrink-0 rounded-full p-0.5 hover:bg-primary/20"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    )}
                    {!isHistory && statusClass && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary ring-1 ring-primary/20">
                        <span>الحالة: {statusClass === "none" ? "بلا حالة" : statusClass}</span>
                        <button
                          type="button"
                          aria-label="إزالة فلتر الحالة"
                          onClick={() => setInput(current => ({ ...current, statusClass: undefined, page: 1 }))}
                          className="shrink-0 rounded-full p-0.5 hover:bg-primary/20"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    )}
                    {isHistory && historyAction !== "all" && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary ring-1 ring-primary/20">
                        <span>
                          النوع: {historyActions.find(item => item.id === historyAction)?.label ?? historyAction}
                        </span>
                        <button
                          type="button"
                          aria-label="إزالة فلتر نوع التغيير"
                          onClick={() => {
                            setHistoryAction("all");
                            setInput(current => ({ ...current, page: 1 }));
                          }}
                          className="shrink-0 rounded-full p-0.5 hover:bg-primary/20"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    )}
                    {input.period !== "all" && activePeriodMeta && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary ring-1 ring-primary/20">
                        <span>الفترة: {activePeriodMeta.label}</span>
                        <button
                          type="button"
                          aria-label="إزالة فلتر الفترة"
                          onClick={() => setInput(current => ({ ...current, period: "all", page: 1 }))}
                          className="shrink-0 rounded-full p-0.5 hover:bg-primary/20"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 rounded-full px-2.5 text-xs text-muted-foreground hover:text-destructive"
                      onClick={resetSearch}
                    >
                      مسح الكل
                    </Button>
                  </div>
                )}
              </div>

              {/* Data Table / States */}
              <div aria-busy={loading}>
                {loading ? (
                  <div className="space-y-3 p-4 sm:p-6" role="status" aria-label="جارٍ تحميل السجل">
                    {[0, 1, 2, 3, 4].map(row => (
                      <div key={row} className="flex items-center gap-3 sm:gap-4">
                        <Skeleton className="h-11 flex-1 rounded-xl" />
                        <Skeleton className="hidden h-11 w-32 rounded-xl sm:block" />
                        <Skeleton className="hidden h-11 w-24 rounded-xl md:block" />
                        <Skeleton className="h-11 w-14 rounded-xl sm:w-16" />
                      </div>
                    ))}
                  </div>
                ) : loadFailed ? (
                  <div className="flex flex-col items-center justify-center px-6 py-14 text-center sm:py-16" role="alert">
                    <div className="mb-3 grid size-14 place-items-center rounded-2xl bg-rose-500/12 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400">
                      <AlertTriangle className="size-7" aria-hidden="true" />
                    </div>
                    <p className="text-base font-bold text-foreground">تعذّر تحميل السجل</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      حدث خطأ أثناء الاتصال بالخادم، يرجى المحاولة مرة أخرى.
                    </p>
                    <Button variant="outline" className="mt-4 gap-2 rounded-xl" onClick={refresh}>
                      <RefreshCw className="size-4" aria-hidden="true" />
                      إعادة المحاولة
                    </Button>
                  </div>
                ) : exportEntries.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-14 text-center sm:py-16">
                    <div className="mb-3 grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground ring-1 ring-border/70">
                      <Activity className="size-7" aria-hidden="true" />
                    </div>
                    <p className="text-base font-bold text-foreground">لا توجد سجلات مطابقة</p>
                    <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                      {hasActiveFilters || input.requestId
                        ? "جرّب تعديل معايير البحث أو مسح الفلاتر لعرض جميع السجلات."
                        : "لم تُسجّل أحداث في هذا القسم بعد."}
                    </p>
                    {hasActiveFilters && (
                      <Button variant="outline" size="sm" className="mt-4 rounded-xl" onClick={resetSearch}>
                        مسح الفلاتر
                      </Button>
                    )}
                  </div>
                ) : isHistory ? (
                  <RuntimeHistoryRows
                    entries={visibleChanges}
                    showDetails={setSelectedChange}
                    sourceLabel={sourceLabel}
                  />
                ) : (
                  <>
                    <div className="hidden overflow-x-auto md:block">
                      <Table>
                        <TableHeader>
                          <TableRow className="border-b border-border/70 bg-muted/40 hover:bg-muted/40">
                            <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                              العملية والتفاصيل
                            </TableHead>
                            <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                              التاريخ والوقت
                            </TableHead>
                            <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                              المصدر
                            </TableHead>
                            <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                              الحساب
                            </TableHead>
                            <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                              الحالة
                            </TableHead>
                            <TableHead scope="col" className="h-11 px-4 text-right text-xs font-bold text-foreground/80">
                              المدة
                            </TableHead>
                            <TableHead scope="col" className="h-11 px-4 text-left text-xs font-bold text-foreground/80">
                              <span className="sr-only">التفاصيل</span>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="divide-y divide-border/60">
                          {visible.map((entry, index) => {
                            const severe = entry.fatal || (entry.status !== undefined && entry.status >= 500);
                            return (
                              <TableRow
                                key={index}
                                onClick={() => setSelectedEntry(entry)}
                                className={`group cursor-pointer border-0 transition-colors ${
                                  severe
                                    ? "bg-rose-500/[0.025] hover:bg-rose-500/[0.06] dark:bg-rose-500/[0.05] dark:hover:bg-rose-500/[0.1]"
                                    : "hover:bg-primary/[0.04] dark:hover:bg-primary/[0.08]"
                                }`}
                              >
                                <TableCell className="max-w-80 px-4 py-3.5 whitespace-normal">
                                  <Operation entry={entry} />
                                </TableCell>
                                <TableCell className="px-4 py-3.5 whitespace-nowrap text-xs text-muted-foreground">
                                  <span className="inline-flex items-center gap-1.5">
                                    <Clock className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
                                    <time>{dateAndTime.format(entry.timestamp)}</time>
                                  </span>
                                </TableCell>
                                <TableCell className="px-4 py-3.5">
                                  <SourcePill source={entry.source} />
                                </TableCell>
                                <TableCell className="max-w-44 px-4 py-3.5 whitespace-normal text-xs">
                                  <RuntimeActorLabel name={entry.actorName} id={entry.userId} />
                                </TableCell>
                                <TableCell className="px-4 py-3.5">
                                  <Status entry={entry} />
                                </TableCell>
                                <TableCell className="px-4 py-3.5 whitespace-nowrap text-xs tabular-nums">
                                  <Duration duration={entry.durationMs} />
                                </TableCell>
                                <TableCell className="px-4 py-3.5 text-left" onClick={event => event.stopPropagation()}>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary"
                                    aria-label={"تفاصيل " + entry.operation}
                                    onClick={() => setSelectedEntry(entry)}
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
                      {visible.map((entry, index) => {
                        const severe = entry.fatal || (entry.status !== undefined && entry.status >= 500);
                        return (
                          <li
                            key={index}
                            onClick={() => setSelectedEntry(entry)}
                            className={`cursor-pointer space-y-2.5 p-3.5 transition-colors active:bg-primary/5 sm:p-4 ${
                              severe ? "bg-rose-500/[0.03] dark:bg-rose-500/[0.06]" : ""
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="min-w-0 flex-1">
                                <Operation entry={entry} />
                              </div>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8 shrink-0 rounded-lg bg-muted/50 text-muted-foreground"
                                aria-label={"تفاصيل " + entry.operation}
                                onClick={event => {
                                  event.stopPropagation();
                                  setSelectedEntry(entry);
                                }}
                              >
                                <Eye className="size-4" aria-hidden="true" />
                              </Button>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <Status entry={entry} />
                              <SourcePill source={entry.source} />
                              {entry.userId !== undefined && (
                                <RuntimeActorLabel name={entry.actorName} id={entry.userId} />
                              )}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
                              <span className="inline-flex items-center gap-1.5">
                                <Clock className="size-3 shrink-0" aria-hidden="true" />
                                <time>{dateAndTime.format(entry.timestamp)}</time>
                              </span>
                              {entry.durationMs !== undefined && <Duration duration={entry.durationMs} />}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </div>

              {/* Pagination Footer */}
              {snapshot && snapshot.total > 0 && !loadFailed && (
                <footer className="flex flex-col gap-3 border-t border-border/70 bg-muted/20 px-4 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground sm:justify-start">
                    <span>إجمالي النتائج:</span>
                    <span className="rounded-full bg-background px-2.5 py-0.5 font-bold text-foreground ring-1 ring-border/70 tabular-nums">
                      {arabicNumber.format(snapshot.total)} سجل
                    </span>
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:flex">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label="الصفحة السابقة"
                      disabled={page <= 1 || loading}
                      className="h-9 justify-center gap-1 rounded-lg px-2.5 text-xs sm:h-8"
                      onClick={() => setInput(current => ({ ...current, page: page - 1 }))}
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                      <span>السابقة</span>
                    </Button>
                    <span className="rounded-lg bg-background px-3 py-1.5 text-center text-xs font-semibold text-foreground ring-1 ring-border/70 tabular-nums sm:py-1">
                      {arabicNumber.format(page)} / {arabicNumber.format(pageCount)}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label="الصفحة التالية"
                      disabled={page >= pageCount || loading}
                      className="h-9 justify-center gap-1 rounded-lg px-2.5 text-xs sm:h-8"
                      onClick={() => setInput(current => ({ ...current, page: page + 1 }))}
                    >
                      <span>التالية</span>
                      <ChevronLeft className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </footer>
              )}
            </>
          )}
        </Card>
      </section>

      {/* Entry Details Modal */}
      <Dialog
        open={canShowEntry}
        onOpenChange={open => {
          if (!open) setSelectedEntry(null);
        }}
      >
        <DialogContent dir="rtl" className="flex max-h-[90dvh] flex-col overflow-hidden rounded-2xl p-4 sm:max-w-2xl sm:p-6">
          <DialogHeader className="shrink-0 pe-10 text-right sm:text-right">
            <DialogTitle className="flex items-center gap-2 text-base font-bold sm:text-lg">
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
                {selectedEntry?.kind === "exception" ? (
                  <ShieldAlert className="size-4 text-rose-600 dark:text-rose-400" />
                ) : (
                  <Activity className="size-4" />
                )}
              </span>
              <span>{selectedEntry?.kind === "exception" ? "تفاصيل الاستثناء" : "تفاصيل الإجراء"}</span>
            </DialogTitle>
            <DialogDescription className="text-right text-xs sm:text-sm">
              وقت التسجيل معروض بتوقيت المملكة العربية السعودية
            </DialogDescription>
          </DialogHeader>
          {selectedEntry && <Details entry={selectedEntry} />}
          {(selectedRequestId || selectedEntry?.diagnostic) && (
            <DialogFooter className="shrink-0 gap-2 border-t border-border/60 pt-3 sm:justify-start">
              {selectedRequestId && (
                <Button className="w-full gap-1.5 rounded-xl sm:w-auto" onClick={() => traceRequest(selectedRequestId)}>
                  <Link2 className="size-4" aria-hidden="true" />
                  تتبّع الطلب
                </Button>
              )}
              {selectedEntry?.diagnostic && (
                <Button
                  variant="outline"
                  className="w-full gap-1.5 rounded-xl sm:w-auto"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(JSON.stringify(selectedEntry, null, 2));
                      toast.success("تم نسخ تفاصيل الاستثناء");
                    } catch {
                      toast.error("تعذّر النسخ. يمكنك استخدام تصدير الصفحة.");
                    }
                  }}
                >
                  <Copy className="size-4" aria-hidden="true" />
                  نسخ التشخيص
                </Button>
              )}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      {/* Change History Details Modal */}
      <Dialog
        open={canShowChange}
        onOpenChange={open => {
          if (!open) setSelectedChange(null);
        }}
      >
        <DialogContent dir="rtl" className="flex max-h-[90dvh] flex-col overflow-hidden rounded-2xl p-4 sm:max-w-3xl sm:p-6">
          <DialogHeader className="shrink-0 pe-10 text-right sm:text-right">
            <DialogTitle className="flex items-center gap-2 text-base font-bold sm:text-lg">
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
                <History className="size-4" />
              </span>
              <span>تفاصيل تغيير البيانات</span>
            </DialogTitle>
            <DialogDescription className="text-right text-xs sm:text-sm">
              مقارنة كاملة لقيم الحقول قبل التغيير وبعده
            </DialogDescription>
          </DialogHeader>
          {selectedChange && <RuntimeHistoryDetails entry={selectedChange} sourceLabel={sourceLabel} />}
          {changeRequestId && (
            <DialogFooter className="shrink-0 border-t border-border/60 pt-3 sm:justify-start">
              <Button className="w-full gap-1.5 rounded-xl sm:w-auto" onClick={() => traceRequest(changeRequestId)}>
                <Link2 className="size-4" aria-hidden="true" />
                تتبّع الطلب
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      {/* Mobile Log Import Modal */}
      <Dialog
        open={importOpen && isRuntimeList}
        onOpenChange={open => {
          setImportOpen(open);
          if (!open) {
            setImportText("");
            setImportError("");
          }
        }}
      >
        <DialogContent dir="rtl" className="flex max-h-[90dvh] flex-col overflow-hidden rounded-2xl p-4 sm:max-w-lg sm:p-6">
          <DialogHeader className="shrink-0 pe-10 text-right sm:text-right">
            <DialogTitle className="flex items-center gap-2 text-base font-bold sm:text-lg">
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-violet-500/12 text-violet-600 dark:text-violet-400">
                <ClipboardPaste className="size-4" />
              </span>
              <span>استيراد سجل الموبايل</span>
            </DialogTitle>
            <DialogDescription className="text-right text-xs leading-relaxed sm:text-sm">
              الصق سجل التشخيص المنسوخ من تطبيق منارة. يبقى السجل متاحًا للمعاينة في هذه الصفحة فقط حتى إغلاقها.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={importMobile} className="min-h-0 flex-1 space-y-4 overflow-y-auto">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-medium">محتوى السجل (JSON)</span>
                {importText.length > 0 && (
                  <span className="tabular-nums">{arabicNumber.format(importText.length)} حرف</span>
                )}
              </div>
              <Textarea
                dir="ltr"
                aria-label="سجل التشخيص"
                placeholder='{"entries": [...]}'
                className="min-h-36 rounded-xl bg-muted/30 font-mono text-xs shadow-inner"
                maxLength={512_000}
                value={importText}
                onChange={event => {
                  setImportText(event.target.value);
                  setImportError("");
                }}
              />
            </div>
            {importError && (
              <div
                className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs font-medium text-destructive"
                role="alert"
              >
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                <span>{importError}</span>
              </div>
            )}
            <DialogFooter className="gap-2 sm:justify-start">
              <Button type="submit" disabled={!importText.trim()} className="w-full gap-1.5 rounded-xl sm:w-auto">
                <ClipboardPaste className="size-4" aria-hidden="true" />
                استيراد السجل
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full rounded-xl sm:w-auto"
                onClick={() => {
                  setImportOpen(false);
                  setImportText("");
                  setImportError("");
                }}
              >
                إلغاء
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
