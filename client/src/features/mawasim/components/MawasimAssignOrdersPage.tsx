import { useDeferredValue, useState } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import { toast } from "sonner";
import {
  ArrowRight,
  ArrowLeft,
  CalendarDays,
  ClipboardList,
  Layers,
  Search,
} from "lucide-react";
import {
  seasonalServiceIds,
  seasonalServices,
  type SeasonalService,
} from "@shared/mawasim";
import {
  MAWASIM_ASSIGNMENT_MAX_ORDERS,
  MAWASIM_ASSIGN_WORK_ORDERS_PATH,
  mawasimAssignmentOrderKey,
} from "@shared/mawasimAssignments";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import {
  MawasimAssignmentRequestList,
  type AssignmentCandidate,
} from "./MawasimAssignmentRequestList";
import { MawasimAssignmentReview } from "./MawasimAssignmentReview";
import { MawasimWorkOrderGroupsPanel } from "./MawasimWorkOrderGroupsPage";

export function MawasimAssignOrdersPage() {
  const seasonId = Number(useParams<{ seasonId: string }>().seasonId);
  const valid = Number.isSafeInteger(seasonId) && seasonId > 0;

  return (
    <DashboardLayout tabletNavigation>
      <main
        dir="rtl"
        className="mx-auto max-w-5xl space-y-3 px-3 py-4 sm:px-5 sm:py-5"
      >
        {valid ? (
          <AssignmentWorkspace key={seasonId} seasonId={seasonId} />
        ) : (
          <p role="alert">تعذّر العثور على الموسم المحدد.</p>
        )}
      </main>
    </DashboardLayout>
  );
}

function AssignmentWorkspace({ seasonId }: { seasonId: number }) {
  const backHref = `/mawasim?seasonId=${seasonId}`;
  const workspaceHref = `${MAWASIM_ASSIGN_WORK_ORDERS_PATH}/${seasonId}`;
  const [, navigate] = useLocation();
  const reportId = new URLSearchParams(useSearch()).get("reportId");
  const [search, setSearch] = useState("");
  const [service, setService] = useState<SeasonalService | "all" | "extra">(
    "all"
  );
  const [page, setPage] = useState(1);
  const [view, setView] = useState<"selection" | "groups">("selection");
  const [selected, setSelected] = useState(
    new Map<string, AssignmentCandidate>()
  );
  const options = trpc.mawasim.assignmentOptions.useQuery({
    seasonId,
    search: useDeferredValue(search),
    service: service === "all" ? undefined : service,
    page,
  });
  const currentPage = options.data?.page ?? 1;
  const totalPages = options.data?.totalPages ?? 1;
  const selectedOrders = Array.from(selected.values());
  const requestCount = new Set(selectedOrders.map(order => order.requestId))
    .size;
  const utils = trpc.useUtils();
  const createReport = trpc.mawasim.createAssignmentReport.useMutation({
    onSuccess: ({ reportId: id }) => {
      setSelected(new Map());
      void utils.mawasim.assignmentOptions.invalidate({ seasonId });
      void utils.mawasim.workOrderGroups.invalidate();
      void utils.mawasim.workOrder.invalidate({ seasonId });
      void utils.mawasim.staff.invalidate();
      navigate(`${workspaceHref}?reportId=${id}`);
    },
    onError: error => {
      toast.error(error.message);
      void options.refetch();
    },
  });

  function selectOrder(order: AssignmentCandidate, checked: boolean) {
    if (createReport.isPending) return;
    setSelected(previous => {
      if (
        checked &&
        (!order.selectable || previous.size >= MAWASIM_ASSIGNMENT_MAX_ORDERS)
      )
        return previous;
      const key = mawasimAssignmentOrderKey(order);
      const next = new Map(previous);
      if (checked) next.set(key, order);
      else next.delete(key);
      return next;
    });
  }

  function openReport() {
    if (selectedOrders.length < 2 || createReport.isPending) return;
    createReport.mutate({
      orders: selectedOrders.map(({ requestId, workOrderId }) => ({
        seasonId,
        requestId,
        workOrderId,
      })),
    });
  }

  if (reportId) {
    return (
      <MawasimAssignmentReview
        seasonId={seasonId}
        reportId={reportId}
        onBack={() => navigate(workspaceHref)}
      />
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground"
        >
          <Link href={backHref}>
            <ArrowRight aria-hidden="true" /> رجوع إلى طلبات الموسم
          </Link>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={view === "groups"}
          onClick={() => setView(view === "groups" ? "selection" : "groups")}
        >
          <Layers aria-hidden="true" />{" "}
          {view === "groups" ? "اختيار أوامر العمل" : "أوامر العمل المجمّعة"}
        </Button>
      </div>
      <header className="rounded-2xl border border-primary/20 bg-gradient-to-bl from-primary/12 via-card to-card p-3 shadow-xs sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-xs">
              <ClipboardList aria-hidden="true" className="size-4.5" />
            </span>
            <div className="space-y-0.5">
              <h1 className="text-base font-bold tracking-tight sm:text-lg">
                {view === "groups"
                  ? "أوامر العمل المجمّعة"
                  : "تكليف مجمّع بأوامر عمل"}
              </h1>
              {view === "selection" && (
                <p className="text-xs text-muted-foreground">
                  اختر أمرَي عمل على الأقل لإنشاء التقرير المدمج.
                </p>
              )}
            </div>
          </div>
          {view === "selection" && options.data?.seasonTitle && (
            <p className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-primary/20 bg-card/80 px-2 py-1 text-xs font-medium text-primary">
              <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />{" "}
              {options.data.seasonTitle}
            </p>
          )}
        </div>
      </header>

      {view === "groups" ? (
        <section className="space-y-3" aria-label="سجل أوامر العمل المجمّعة">
          <MawasimWorkOrderGroupsPanel collapsible />
        </section>
      ) : (
        <>
          <section
            aria-labelledby="mawasim-assignment-requests"
            className="min-w-0 space-y-3 rounded-2xl border bg-card p-3 shadow-xs sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="mawasim-assignment-requests"
                className="text-sm font-bold"
              >
                طلبات الموسم
              </h2>
              {options.data && (
                <p className="text-xs text-muted-foreground">
                  الطلبات المطابقة{" "}
                  {options.data.totalRequests.toLocaleString("ar-SA")}
                </p>
              )}
            </div>
            <div className="grid gap-2.5 rounded-xl bg-muted/50 p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.55fr)]">
              <div className="space-y-1.5">
                <Label htmlFor="mawasim-assignment-search" className="text-xs">
                  البحث
                </Label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-s-2.5 top-2.5 size-3.5 text-muted-foreground"
                  />
                  <Input
                    id="mawasim-assignment-search"
                    className="h-8 bg-background ps-8"
                    value={search}
                    maxLength={120}
                    placeholder="اسم المسجد أو رقم الطلب أو أمر العمل"
                    onChange={event => {
                      setSearch(event.target.value);
                      setPage(1);
                    }}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mawasim-assignment-service" className="text-xs">
                  الخدمة
                </Label>
                <Select
                  value={service}
                  onValueChange={value => {
                    setService(value as typeof service);
                    setPage(1);
                  }}
                >
                  <SelectTrigger
                    id="mawasim-assignment-service"
                    size="sm"
                    className="w-full bg-background"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    <SelectItem value="all">جميع الخدمات</SelectItem>
                    {seasonalServiceIds.map(id => (
                      <SelectItem key={id} value={id}>
                        {seasonalServices[id].label}
                      </SelectItem>
                    ))}
                    <SelectItem value="extra">الخدمات الإضافية</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {options.isLoading ? (
              <div
                role="status"
                aria-label="جارٍ تحميل الطلبات"
                className="space-y-3"
              >
                <Skeleton className="h-12 rounded-xl" />
                <Skeleton className="h-12 rounded-xl" />
              </div>
            ) : options.error ? (
              <p
                role="alert"
                className="rounded-2xl border border-destructive/30 p-4 text-sm text-destructive"
              >
                {options.error.message}
              </p>
            ) : options.data?.requests.length ? (
              <MawasimAssignmentRequestList
                requests={options.data.requests}
                selected={selected}
                onSelect={selectOrder}
              />
            ) : (
              <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                {search || service !== "all"
                  ? "لا توجد طلبات تطابق البحث أو الخدمة المحددة."
                  : "لا توجد أوامر عمل صادرة في هذا الموسم بعد."}
              </p>
            )}
            {totalPages > 1 && (
              <nav
                aria-label="صفحات طلبات الموسم"
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-sm text-muted-foreground"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  السابق
                </Button>
                <span>
                  صفحة {currentPage} من {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage(currentPage + 1)}
                >
                  التالي
                </Button>
              </nav>
            )}
          </section>
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/95 p-2.5 shadow-sm backdrop-blur-sm sm:px-3">
            <p aria-live="polite" className="text-xs text-muted-foreground">
              أوامر العمل المحددة{" "}
              <bdi className="font-semibold text-foreground">
                {selected.size.toLocaleString("ar-SA")}
              </bdi>
              {" · "}الطلبات{" "}
              <bdi className="font-semibold text-foreground">
                {requestCount.toLocaleString("ar-SA")}
              </bdi>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {selected.size > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={createReport.isPending}
                  onClick={() => setSelected(new Map())}
                >
                  مسح التحديد
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={selected.size < 2 || createReport.isPending}
                onClick={openReport}
              >
                {createReport.isPending
                  ? "جارٍ إنشاء التقرير…"
                  : "التالي · مراجعة التقرير"}{" "}
                <ArrowLeft aria-hidden="true" />
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
