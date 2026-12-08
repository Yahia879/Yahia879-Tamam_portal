import { useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { RUNTIME_LOG_PERMISSIONS_BY_VIEW, type RuntimeLogView } from "@shared/runtimeLogPermission";
import {
  Activity, ArrowDownToLine, ChevronLeft, ChevronRight, ClipboardPaste, Eye, ListFilter,
  History, Layers, Monitor, RefreshCw, Search, Server, ShieldAlert, Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
  mobileLogImportSchema, paginateRuntimeLogs, runtimeHistoryListInput, runtimeLogListInput, runtimeStatusClasses,
  type RuntimeHistoryEntry, type RuntimeHistoryListInput, type RuntimeLogListInput,
} from "@shared/runtime-log-view";

const sources = [
  { id: "all", label: "جميع المصادر", icon: Layers },
  { id: "backend", label: "الخادم", icon: Server },
  { id: "web", label: "الويب", icon: Monitor },
  { id: "mobile", label: "الموبايل", icon: Smartphone },
] as const;
const kinds = [
  { id: "action", label: "سجل الإجراءات", icon: Activity },
  { id: "exception", label: "سجل الاستثناءات", icon: ShieldAlert },
] as const;
const tabs = [
  ...kinds,
  { id: "history", label: "سجل التغييرات", icon: History },
  { id: "summary", label: "ملخّص الأخطاء المتكررة", icon: Layers },
] as const;
const periods = [
  { id: "all", label: "كل الفترات" },
  { id: "day", label: "آخر ٢٤ ساعة" },
  { id: "week", label: "آخر ٧ أيام" },
  { id: "month", label: "آخر ٣٠ يومًا" },
] as const;
const arabicNumber = new Intl.NumberFormat("ar-SA");
const dateAndTime = new Intl.DateTimeFormat("ar-SA", {
  dateStyle: "medium", timeStyle: "medium", calendar: "gregory", timeZone: "Asia/Riyadh",
});

function sourceLabel(source: LogSource) {
  return sources.find(item => item.id === source)?.label ?? source;
}

function Status({ entry }: { entry: RuntimeLogEntry }) {
  if (entry.status === undefined) return <span className="text-muted-foreground">—</span>;
  return (
    <Badge variant={entry.status >= 500 ? "destructive" : entry.status >= 400 ? "outline" : "secondary"} dir="ltr">
      {entry.status}
    </Badge>
  );
}

function Duration({ duration }: { duration?: number }) {
  return duration === undefined ? <span className="text-muted-foreground">—</span> : <span>{arabicNumber.format(duration)} مللي ثانية</span>;
}

const entityLabels: Record<string, string> = {
  account: "حساب", category: "تصنيف", project: "مشروع", "boq-item": "بند كميات",
  contract: "عقد", payment: "دفعة", voucher: "سند قبض", mosque: "مسجد", attachment: "مرفق",
  request: "طلب", season: "موسم", "season-request": "طلب موسم", "season-grant": "تصريح تسجيل موسم",
  "season-exception": "طلب استثناء موسم", "disbursement-request": "طلب صرف", "disbursement-order": "أمر صرف",
};
const serviceLabels: Record<string, string> = {
  auth: "المصادقة", categories: "التصنيفات", reports: "التقارير", notifications: "الإشعارات",
  projects: "المشاريع", contracts: "العقود", mosques: "المساجد", requests: "الطلبات", mawasim: "مواسم", disbursements: "الصرف",
  uploads: "المرفقات", "project-surplus": "تسوية فائض المشروع", "web-app": "واجهة الويب",
  "mobile-app": "تطبيق الموبايل", server: "الخادم", api: "واجهة API",
};
const stageLabels: Record<string, string> = {
  execution: "التنفيذ", runtime: "وقت التشغيل", render: "عرض الواجهة", generation: "التوليد",
  database: "قاعدة البيانات", delivery: "الإرسال", "provider-response": "رد الخدمة",
  connection: "الاتصال", timeout: "انتهاء المهلة", response: "معالجة الاستجابة",
  upload: "رفع الملف", download: "تنزيل الملف", delete: "حذف الملف",
  session: "استعادة الجلسة", startup: "بدء التشغيل", "background-job": "مهمة خلفية",
  authentication: "المصادقة", authorization: "التحقق من الصلاحيات", validation: "التحقق من المدخلات",
};

function displayLogLabel(labels: Record<string, string>, key: string) {
  return Object.hasOwn(labels, key) ? labels[key] : key;
}

function TargetLabel({ target }: { target: NonNullable<RuntimeLogEntry["target"]> }) {
  return <span>{displayLogLabel(entityLabels, target.entityType)} {target.entityId && <bdi className="tabular-nums">#{target.entityId}</bdi>}</span>;
}

function Operation({ entry }: { entry: RuntimeLogEntry }) {
  return (
    <div className="min-w-0">
      <bdi className="break-all font-mono text-xs font-semibold">{entry.operation}</bdi>
      {entry.code && <div className="mt-1 text-xs text-muted-foreground"><bdi>{entry.code}</bdi></div>}
      {entry.target && <div className="mt-1 text-xs text-muted-foreground"><TargetLabel target={entry.target} /></div>}
    </div>
  );
}

function exportPage(entries: readonly unknown[], source: RuntimeLogListInput["source"], kind: Exclude<RuntimeLogView, "summary">) {
  const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `manara-${source}-${kind}-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const diagnosticFields: Array<[keyof RuntimeEnvironment, string]> = [
  ["deviceType", "نوع الجهاز"], ["deviceModel", "طراز الجهاز"], ["manufacturer", "الشركة"],
  ["os", "نظام التشغيل"], ["osVersion", "إصدار النظام"], ["browser", "المتصفح"], ["browserVersion", "إصدار المتصفح"],
  ["runtime", "بيئة التشغيل"], ["runtimeVersion", "إصدار بيئة التشغيل"], ["appVersion", "إصدار التطبيق"],
  ["architecture", "معمارية المعالج"], ["cpuCores", "الأنوية المتاحة"], ["memoryGB", "الذاكرة التقريبية (GB)"],
];

function EnvironmentDetails({ title, values }: { title: string; values?: RuntimeEnvironment }) {
  if (!values) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <dl className="grid gap-x-3 gap-y-2 rounded-xl border bg-muted/25 p-3 sm:grid-cols-2">
        {diagnosticFields.map(([key, label]) => values[key] === undefined ? null : (
          <div key={key} className="min-w-0 text-sm">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="break-words"><bdi>{values[key]}</bdi></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ExceptionDiagnostics({ diagnostic }: { diagnostic: RuntimeDiagnostics }) {
  return (
    <>
      <EnvironmentDetails title="الجهاز وبيئة التشغيل" values={diagnostic.environment} />
      <EnvironmentDetails title="المتصفح المتصل بالخادم" values={diagnostic.clientEnvironment} />
      {diagnostic.stack?.length ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">تتبّع الخطأ (Stack trace) · {arabicNumber.format(diagnostic.stack.length)} إطار</h3>
          <pre dir="ltr" className="overflow-x-auto rounded-xl border bg-muted/35 p-3 text-xs leading-relaxed">
            {diagnostic.stack.map(frame => [
              frame.functionName ? frame.functionName + " " : "",
              frame.file, ":", frame.line, frame.column === undefined ? "" : ":" + frame.column,
            ].join("")).join("\n")}
          </pre>
        </section>
      ) : null}
    </>
  );
}

function Details({ entry }: { entry: RuntimeLogEntry }) {
  const fields: Array<[string, ReactNode]> = [
    ["العملية", <bdi className="break-all font-mono text-xs">{entry.operation}</bdi>],
    ["المصدر", sourceLabel(entry.source)],
    ["التاريخ والوقت", dateAndTime.format(entry.timestamp)],
    ["حالة الاستجابة", <Status entry={entry} />],
    ["مدة التنفيذ", <Duration duration={entry.durationMs} />],
  ];
  if (entry.code) fields.push(["رمز الاستثناء", <bdi>{entry.code}</bdi>]);
  if (entry.userId !== undefined) fields.push(["الحساب", <RuntimeActorLabel name={entry.actorName} id={entry.userId} />]);
  if (entry.target) fields.push(["السجل المتأثر", <TargetLabel target={entry.target} />]);
  if (entry.failureContext) {
    const { service, stage } = entry.failureContext;
    fields.push(["الخدمة", <bdi>{displayLogLabel(serviceLabels, service)}</bdi>]);
    fields.push(["مرحلة الخطأ", displayLogLabel(stageLabels, stage)]);
  }
  if (entry.userRole) fields.push(["دور الحساب", <bdi>{entry.userRole}</bdi>]);
  if (entry.requestId) fields.push(["معرّف الطلب", <bdi className="break-all font-mono text-xs">{entry.requestId}</bdi>]);
  if (entry.diagnostic?.errorType) fields.push(["فئة الخطأ", <bdi>{entry.diagnostic.errorType}</bdi>]);
  if (entry.diagnostic?.systemCode) fields.push(["رمز النظام", <bdi>{entry.diagnostic.systemCode}</bdi>]);
  if (entry.line !== undefined) fields.push(["سطر الخطأ", arabicNumber.format(entry.line)]);
  if (entry.column !== undefined) fields.push(["عمود الخطأ", arabicNumber.format(entry.column)]);
  if (entry.fatal) fields.push(["نوع الاستثناء", "خطأ أوقف التطبيق"]);
  return (
    <div className="max-h-[62vh] space-y-4 overflow-y-auto">
      <dl className="divide-y divide-border rounded-xl border bg-muted/25 px-4">
      {fields.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-3 py-3 text-sm">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 font-medium">{value}</dd>
        </div>
      ))}
      </dl>
      {entry.diagnostic && <ExceptionDiagnostics diagnostic={entry.diagnostic} />}
    </div>
  );
}

export default function RuntimeLogs() {
  const { user } = useAuth();
  const { data: permissions } = trpc.permissions.getUserPermissions.useQuery({ userId: user?.id ?? 0 }, { enabled: !!user });
  const visibleTabs = tabs.filter(tab => permissions?.includes(RUNTIME_LOG_PERMISSIONS_BY_VIEW[tab.id]));
  const [chosenView, setView] = useState<RuntimeLogView>("action");
  const view = visibleTabs.some(tab => tab.id === chosenView) ? chosenView : visibleTabs[0]?.id;
  const isSummary = view === "summary";
  const isRuntimeList = view === "action" || view === "exception";
  const [historyAction, setHistoryAction] = useState<RuntimeHistoryListInput["action"]>("all");
  const [input, setInput] = useState<Omit<RuntimeLogListInput, "kind">>({ source: "all", search: "", period: "all", page: 1 });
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
    enabled: isRuntimeList && !isImported, refetchOnWindowFocus: false, retry: false,
  });
  const { service, statusClass, ...historyInput } = input;
  const history = trpc.runtimeLogs.history.useQuery({ ...historyInput, action: historyAction, table: "" }, {
    enabled: isHistory, refetchOnWindowFocus: false, retry: false,
  });
  const summary = trpc.runtimeLogs.exceptionSummary.useQuery(undefined, {
    enabled: isSummary,
    refetchOnWindowFocus: false,
    refetchInterval: isSummary
      ? query => query.state.data?.state === "pending" ? 2000 : 60_000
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

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const digits = actorDraft.trim().replace(/[٠-٩۰-۹]/g, digit => String("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹".indexOf(digit) % 10));
    const userId = digits ? Number(digits) : undefined;
    if (digits && (!/^\d+$/.test(digits) || !runtimeLogListInput.shape.userId.safeParse(userId).success)) {
      toast.error("أدخل رقم حساب صحيحًا.");
      return;
    }
    const serviceText = serviceDraft.trim();
    const serviceId = Object.entries(serviceLabels).find(([, label]) => label === serviceText)?.[0] ?? serviceText;
    setInput(current => ({
      ...current, search: searchDraft.trim(), userId,
      service: isHistory ? current.service : serviceId || undefined, page: 1,
    }));
  }

  function resetSearch() {
    setSearchDraft("");
    setActorDraft("");
    setServiceDraft("");
    setInput(current => ({
      ...current, search: "", userId: undefined, service: undefined, statusClass: undefined, page: 1,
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
      toast.success("تم استيراد سجل الموبايل");
    } catch {
      setImportError("تعذّر قراءة السجل. انسخ سجل التشخيص كاملًا من تطبيق منارة.");
    }
  }

  return (
    <DashboardLayout>
      <section aria-labelledby="runtime-logs-title" dir="rtl" className="mx-auto max-w-7xl space-y-5 pb-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary sm:size-13">
              <Activity className="size-5 sm:size-6" aria-hidden="true" />
            </div>
            <div>
              <h1 id="runtime-logs-title" className="text-2xl font-bold tracking-tight sm:text-3xl">سجل النظام</h1>
              <p className="mt-1 text-sm text-muted-foreground">الإجراءات والاستثناءات وتغييرات البيانات</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {view && !isImported && <Button variant="outline" onClick={refresh} disabled={loading}>
              <RefreshCw aria-hidden="true" /> تحديث
            </Button>}
            {view && view !== "summary" && <Button onClick={() => exportPage(exportEntries, source, view)} disabled={!canExport}>
              <ArrowDownToLine aria-hidden="true" /> تصدير الصفحة
            </Button>}
          </div>
        </header>

        {view && !isSummary && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3" role="group" aria-label="مصدر السجل">
          {sources.map(({ id, label, icon: Icon }) => (
            <Button key={id} variant="outline" aria-pressed={source === id}
              className="h-12 gap-2 px-2 text-xs aria-pressed:border-primary/50 aria-pressed:bg-primary/10 aria-pressed:text-primary sm:h-14 sm:text-sm"
              onClick={() => setInput(current => ({ ...current, source: id, page: 1 }))}>
              <Icon aria-hidden="true" /> {label}
            </Button>
          ))}
        </div>}

        <Card className="gap-0 overflow-hidden py-0 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-3 py-3 sm:px-5">
            <div className="flex flex-wrap gap-1 rounded-xl bg-muted/70 p-1" role="group" aria-label="نوع السجل">
              {visibleTabs.map(({ id, label, icon: Icon }) => (
                <Button key={id} variant="ghost" size="sm" aria-pressed={view === id}
                  className="text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
                  onClick={() => {
                    setView(id);
                    setInput(current => ({ ...current, page: 1 }));
                  }}>
                  <Icon aria-hidden="true" /> {label}
                </Button>
              ))}
            </div>
            {isRuntimeList && source === "mobile" && !isImported && (
              <Button size="sm" variant="ghost" onClick={() => { setImportError(""); setImportOpen(true); }}>
                <ClipboardPaste aria-hidden="true" /> استيراد سجل محلي
              </Button>
            )}
            {isImported && (
              <Button size="sm" variant="ghost" onClick={() => { setMobileEntries(null); setInput(current => ({ ...current, page: 1 })); }}>
                إزالة السجل المستورد
              </Button>
            )}
          </div>

          {isSummary && (
            <section className="space-y-3 px-3 py-4 sm:px-5" aria-labelledby="exception-summary-title">
              <h2 id="exception-summary-title" className="font-semibold">الأخطاء المتكررة خلال ٢٤ ساعة</h2>
                <div className="space-y-2">
                  {summary.isError || summary.data?.state === "unavailable" ? (
                    <p className="text-sm text-muted-foreground">تعذّر تحميل ملخّص الأخطاء.</p>
                  ) : summary.data?.state === "ready" ? (
                    <>
                      {summary.data.truncated && <p className="text-xs text-muted-foreground">الملخّص مبني على أحدث ٥٬٠٠٠ استثناء.</p>}
                      {summary.data.groups.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد أخطاء متكررة في الملخّص.</p> : (
                        <ul className="divide-y rounded-lg border bg-background">
                          {summary.data.groups.map(group => (
                            <li key={JSON.stringify([group.source, group.service, group.operation, group.stage, group.code, group.systemCode, group.status])} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                              <div>
                                <bdi className="break-all font-mono text-xs font-semibold">{group.operation}</bdi>
                                <p className="text-xs text-muted-foreground">
                                  {sourceLabel(group.source)} · {displayLogLabel(serviceLabels, group.service)} · {displayLogLabel(stageLabels, group.stage)}
                                  {(group.systemCode ?? group.code) && <> · <bdi>{group.systemCode ?? group.code}</bdi></>}
                                  {group.status !== null && <> · <bdi>{group.status}</bdi></>}
                                </p>
                              </div>
                              <div className="text-xs text-muted-foreground">
                                <Badge variant="secondary">{arabicNumber.format(group.count)} مرات</Badge>
                                <p className="mt-1">آخر ظهور <time>{dateAndTime.format(group.lastSeen)}</time></p>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="text-xs text-muted-foreground">جميع المصادر · آخر تحديث <time>{dateAndTime.format(summary.data.generatedAt)}</time></p>
                    </>
                  ) : <p role="status" className="text-sm text-muted-foreground">جارٍ إعداد ملخّص الأخطاء…</p>}
                </div>
            </section>
          )}

          {view && !isSummary && <>
          {input.requestId && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-primary/5 px-3 py-2 text-sm sm:px-5">
              <span className="font-medium">تتبّع الطلب</span>
              <bdi className="break-all font-mono text-xs">{input.requestId}</bdi>
              <Button type="button" variant="ghost" size="sm" onClick={() =>
                setInput(current => ({ ...current, requestId: undefined, page: 1 }))}>إنهاء التتبّع</Button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 border-b px-3 py-4 sm:px-5">
            <form onSubmit={applySearch} className="flex w-full flex-wrap items-center gap-2">
              <div className="relative min-w-44 flex-1 sm:flex-none">
                <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input aria-label="البحث في السجل" placeholder={isHistory ? "الجدول أو رقم السجل أو الطلب" : "العملية أو معرّف الطلب"} className="ps-9"
                  maxLength={120} value={searchDraft} onChange={event => setSearchDraft(event.target.value)} />
              </div>
              <Input aria-label="معرّف الحساب" placeholder="رقم الحساب" inputMode="numeric"
                maxLength={16} className="w-28" value={actorDraft} onChange={event => setActorDraft(event.target.value)} />
              {!isHistory && (
                <>
                  <Input aria-label="الخدمة" placeholder="الخدمة" list="runtime-log-services" maxLength={64}
                    className="w-36" value={serviceDraft} onChange={event => setServiceDraft(event.target.value)} />
                  <datalist id="runtime-log-services">
                    {Object.entries(serviceLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </datalist>
                </>
              )}
              <Button type="submit" variant="outline">بحث</Button>
              {(input.search || input.userId || (!isHistory && (service || statusClass))) && (
                <Button type="button" variant="ghost" onClick={resetSearch}>مسح الفلاتر</Button>
              )}
            </form>
            {!isHistory && <Select value={statusClass ?? "all"} onValueChange={value => {
              const selected = runtimeLogListInput.shape.statusClass.safeParse(value === "all" ? undefined : value);
              if (selected.success) setInput(current => ({ ...current, statusClass: selected.data, page: 1 }));
            }}>
              <SelectTrigger aria-label="حالة الاستجابة" className="w-full sm:w-41"><SelectValue /></SelectTrigger>
              <SelectContent dir="rtl">
                <SelectItem value="all">كل حالات الاستجابة</SelectItem>
                {runtimeStatusClasses.map(status => (
                  <SelectItem key={status} value={status}>
                    {status === "none" ? "بلا حالة استجابة" : <bdi>{status}</bdi>}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>}
            {isHistory && <Select value={historyAction} onValueChange={action => {
              const selected = runtimeHistoryListInput.shape.action.safeParse(action);
              if (selected.success) {
                setHistoryAction(selected.data);
                setInput(current => ({ ...current, page: 1 }));
              }
            }}>
              <SelectTrigger aria-label="نوع التغيير" className="w-full sm:w-36"><SelectValue /></SelectTrigger>
              <SelectContent dir="rtl">
                <SelectItem value="all">كل التغييرات</SelectItem>
                {historyActions.map(action => <SelectItem key={action.id} value={action.id}>{action.label}</SelectItem>)}
              </SelectContent>
            </Select>}
            <Select value={input.period} onValueChange={period => {
              const selected = runtimeLogListInput.shape.period.safeParse(period);
              if (selected.success) setInput(current => ({ ...current, period: selected.data, page: 1 }));
            }}>
              <SelectTrigger aria-label="الفترة الزمنية" className="w-full sm:w-39">
                <ListFilter className="size-4" aria-hidden="true" /><SelectValue />
              </SelectTrigger>
              <SelectContent dir="rtl">
                {periods.map(period => <SelectItem key={period.id} value={period.id}>{period.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div aria-busy={loading}>
            {loading ? (
              <div className="space-y-3 p-4 sm:p-5" role="status" aria-label="جارٍ تحميل السجل">
                {[0, 1, 2, 3].map(row => <Skeleton key={row} className="h-11 rounded-lg" />)}
              </div>
            ) : loadFailed ? (
              <div className="px-5 py-12 text-center" role="alert">
                <p className="font-semibold">تعذّر تحميل السجل</p>
                <Button variant="outline" className="mt-3" onClick={refresh}>إعادة المحاولة</Button>
              </div>
            ) : exportEntries.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <Activity className="mx-auto mb-3 size-6 text-muted-foreground" aria-hidden="true" />
                <p className="font-semibold">لا توجد سجلات مطابقة</p>
              </div>
            ) : isHistory ? (
              <RuntimeHistoryRows entries={visibleChanges} showDetails={setSelectedChange} sourceLabel={sourceLabel} />
            ) : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <TableHeader className="bg-muted/30">
                      <TableRow>
                        <TableHead scope="col" className="text-start">العملية</TableHead>
                        <TableHead scope="col" className="text-start">التاريخ والوقت</TableHead>
                        <TableHead scope="col" className="text-start">المصدر</TableHead>
                        <TableHead scope="col" className="text-start">الحساب</TableHead>
                        <TableHead scope="col" className="text-start">الحالة</TableHead>
                        <TableHead scope="col" className="text-start">المدة</TableHead>
                        <TableHead scope="col" className="text-end"><span className="sr-only">التفاصيل</span></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visible.map((entry, index) => (
                        <TableRow key={index}>
                          <TableCell className="max-w-72 whitespace-normal"><Operation entry={entry} /></TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{dateAndTime.format(entry.timestamp)}</TableCell>
                          <TableCell>{sourceLabel(entry.source)}</TableCell>
                          <TableCell className="max-w-36 whitespace-normal text-xs"><RuntimeActorLabel name={entry.actorName} id={entry.userId} /></TableCell>
                          <TableCell><Status entry={entry} /></TableCell>
                          <TableCell className="whitespace-nowrap text-xs tabular-nums"><Duration duration={entry.durationMs} /></TableCell>
                          <TableCell className="text-end">
                            <Button variant="ghost" size="icon" aria-label={"تفاصيل " + entry.operation} onClick={() => setSelectedEntry(entry)}>
                              <Eye aria-hidden="true" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <ul className="divide-y divide-border md:hidden">
                  {visible.map((entry, index) => (
                    <li key={index} className="space-y-2 px-4 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <Operation entry={entry} />
                        <Button variant="ghost" size="icon" className="-mt-1 shrink-0" aria-label={"تفاصيل " + entry.operation} onClick={() => setSelectedEntry(entry)}>
                          <Eye aria-hidden="true" />
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                        <time>{dateAndTime.format(entry.timestamp)}</time>
                        <span>{sourceLabel(entry.source)}</span>
                        {entry.userId !== undefined && <RuntimeActorLabel name={entry.actorName} id={entry.userId} />}
                        <Status entry={entry} />
                        {entry.durationMs !== undefined && <Duration duration={entry.durationMs} />}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          {snapshot && snapshot.total > 0 && !loadFailed && (
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-3 text-sm sm:px-5">
              <span className="text-muted-foreground">{arabicNumber.format(snapshot.total)} سجل</span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="icon" aria-label="الصفحة السابقة" disabled={page <= 1 || loading}
                  onClick={() => setInput(current => ({ ...current, page: page - 1 }))}>
                  <ChevronRight aria-hidden="true" />
                </Button>
                <span>{arabicNumber.format(page)} من {arabicNumber.format(pageCount)}</span>
                <Button variant="outline" size="icon" aria-label="الصفحة التالية" disabled={page >= pageCount || loading}
                  onClick={() => setInput(current => ({ ...current, page: page + 1 }))}>
                  <ChevronLeft aria-hidden="true" />
                </Button>
              </div>
            </footer>
          )}
          </>}
        </Card>
      </section>

      <Dialog open={canShowEntry} onOpenChange={open => { if (!open) setSelectedEntry(null); }}>
        <DialogContent dir="rtl">
          <DialogHeader className="pe-8 text-right sm:text-right">
            <DialogTitle>تفاصيل السجل</DialogTitle>
            <DialogDescription>وقت التسجيل بتوقيت السعودية</DialogDescription>
          </DialogHeader>
          {selectedEntry && <Details entry={selectedEntry} />}
          {(selectedRequestId || selectedEntry?.diagnostic) && (
            <DialogFooter>
              {selectedEntry?.diagnostic && <Button variant="outline" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(JSON.stringify(selectedEntry, null, 2));
                  toast.success("تم نسخ تفاصيل الاستثناء");
                } catch {
                  toast.error("تعذّر النسخ. يمكنك استخدام تصدير الصفحة.");
                }
              }}>نسخ التشخيص</Button>}
              {selectedRequestId && <Button variant="outline" onClick={() => traceRequest(selectedRequestId)}>تتبّع الطلب</Button>}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={canShowChange} onOpenChange={open => { if (!open) setSelectedChange(null); }}>
        <DialogContent dir="rtl" className="sm:max-w-2xl">
          <DialogHeader className="pe-8 text-right sm:text-right">
            <DialogTitle>تفاصيل التغيير</DialogTitle>
            <DialogDescription>قيم الحقول قبل التغيير وبعده</DialogDescription>
          </DialogHeader>
          {selectedChange && <RuntimeHistoryDetails entry={selectedChange} sourceLabel={sourceLabel} />}
          {changeRequestId && <DialogFooter>
            <Button variant="outline" onClick={() => traceRequest(changeRequestId)}>تتبّع الطلب</Button>
          </DialogFooter>}
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen && isRuntimeList} onOpenChange={open => {
        setImportOpen(open);
        if (!open) { setImportText(""); setImportError(""); }
      }}>
        <DialogContent dir="rtl">
          <DialogHeader className="pe-8 text-right sm:text-right">
            <DialogTitle>استيراد سجل الموبايل</DialogTitle>
            <DialogDescription>الصق سجل التشخيص المنسوخ من تطبيق منارة. يبقى السجل في هذه الصفحة حتى إغلاقها.</DialogDescription>
          </DialogHeader>
          <form onSubmit={importMobile} className="space-y-4">
            <Textarea dir="ltr" aria-label="سجل التشخيص" placeholder="JSON" className="min-h-32 font-mono text-xs"
              maxLength={512_000} value={importText} onChange={event => { setImportText(event.target.value); setImportError(""); }} />
            {importError && <p className="text-sm text-destructive" role="alert">{importError}</p>}
            <DialogFooter><Button type="submit" disabled={!importText.trim()}>استيراد السجل</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
