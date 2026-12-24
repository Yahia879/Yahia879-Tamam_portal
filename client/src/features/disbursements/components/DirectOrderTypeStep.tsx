import { useState } from "react";
import { ArrowLeft, ArrowRight, Layers, MoonStar, Receipt } from "lucide-react";
import { useLocation } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { isDashboardViewerUser } from "@/lib/dashboardViewer";
import { hasRouteAccess } from "@/lib/routePermissions";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { hasMawasimSeasonViewPermission, MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION } from "@shared/mawasimPermissions";
import { DIRECT_ORDER_PATH } from "../utils/directOrderRoute";

const options = [
  {
    source: "custom",
    title: "إنشاء أمر صرف مخصص",
    description: "سداد مورد لمرة واحدة، فواتير سداد، أو مصروفات منوعة.",
    Icon: Receipt,
    active: "bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-500/80 dark:border-indigo-500/60 shadow-xs ring-2 ring-indigo-500/20",
    idle: "hover:border-indigo-300 dark:hover:border-indigo-800",
    activeIcon: "bg-indigo-600 text-white",
    idleIcon: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400 group-hover:bg-indigo-200",
    activeTitle: "text-indigo-900 dark:text-indigo-200",
    activeDescription: "text-indigo-800 dark:text-indigo-300",
    dot: "bg-indigo-600",
  },
  {
    source: "mawasim-selection",
    title: "إنشاء أمر صرف لبرنامج مواسم",
    description: "اختيار الموسم وأوامر الإغلاق المستحقة لإصدار أمر الصرف.",
    Icon: MoonStar,
    active: "bg-teal-50/80 dark:bg-teal-950/30 border-teal-500/80 dark:border-teal-500/60 shadow-xs ring-2 ring-teal-500/20",
    idle: "hover:border-teal-300 dark:hover:border-teal-800",
    activeIcon: "bg-teal-600 text-white",
    idleIcon: "bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400 group-hover:bg-teal-200",
    activeTitle: "text-teal-900 dark:text-teal-200",
    activeDescription: "text-teal-800 dark:text-teal-300",
    dot: "bg-teal-600",
  },
] as const;

type OrderSource = (typeof options)[number]["source"];

export function DirectOrderTypeStep({ search }: { search: string }) {
  const { user } = useAuth();
  const { data: permissions = [] } = trpc.permissions.getUserPermissions.useQuery({ userId: user?.id ?? 0 }, { enabled: !!user });
  const [, navigate] = useLocation();
  const [selected, setSelected] = useState<OrderSource | null>(null);
  const role = isDashboardViewerUser(user) ? "dashboard_viewer" : user?.role ?? "";
  const canCreateCustom = !!user && hasRouteAccess(DIRECT_ORDER_PATH, role, permissions, "customRole" in user && Boolean(user.customRole), user);
  const canCreateMawasim = role !== "dashboard_viewer" && hasMawasimSeasonViewPermission(permissions) && permissions.includes(MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION);
  const available = { custom: canCreateCustom, "mawasim-selection": canCreateMawasim };
  const active = selected && available[selected] ? selected : options.find(option => available[option.source])?.source;

  function next() {
    if (!active) return;
    const params = new URLSearchParams(search);
    params.set("source", active);
    navigate(`${DIRECT_ORDER_PATH}?${params}`);
  }

  return (
    <DashboardLayout tabletNavigation>
      <div dir="rtl" className="mx-auto max-w-4xl space-y-4 sm:space-y-6">
        <header className="flex items-center gap-2.5 pb-1 sm:gap-3">
          <Button type="button" variant="outline" size="icon" aria-label="رجوع"
            onClick={() => {
              if (window.history.length > 1) window.history.back();
              else navigate(canCreateCustom ? "/disbursement-orders" : "/mawasim");
            }}
            className="size-10 shrink-0 rounded-full text-muted-foreground hover:bg-muted max-lg:size-11">
            <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5" />
          </Button>
          <h1 className="text-lg font-bold text-foreground sm:text-2xl">إنشاء أمر صرف مباشر</h1>
        </header>

        <ol aria-label="خطوات إنشاء أمر الصرف" className="relative mx-auto flex max-w-xl items-start justify-between gap-2 px-1 py-1 before:absolute before:inset-x-14 before:top-5 before:h-0.5 before:rounded-full before:bg-border sm:px-4 sm:py-2 sm:before:top-6">
          {["نوع أمر الصرف", "تفاصيل الأمر", "البيانات المالية"].map((label, index) => (
            <li key={label} aria-current={index === 0 ? "step" : undefined} className="z-10 flex w-1/3 flex-col items-center gap-1.5 text-center">
              <span className={cn("flex size-8 items-center justify-center rounded-full border text-xs font-bold sm:size-9", index === 0 ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-background text-muted-foreground")}>
                {["١", "٢", "٣"][index]}
              </span>
              <span className={cn("text-[10px] font-semibold leading-tight sm:text-xs", index === 0 ? "text-primary" : "text-muted-foreground")}>{label}</span>
            </li>
          ))}
        </ol>

        <Card className="gap-0 overflow-hidden rounded-xl border-border/60 bg-white py-0 shadow-sm dark:bg-slate-900">
          <CardHeader className="border-b border-border/40 bg-muted/30 p-4 text-right sm:px-6 sm:py-4">
            <CardTitle className="flex items-center gap-2 text-sm font-bold text-foreground sm:text-base">
              <Layers className="size-4.5 shrink-0 text-primary" /> الخطوة 1: اختيار نوع أمر الصرف
            </CardTitle>
            <CardDescription className="text-xs">حدد مسار أمر الصرف للمتابعة.</CardDescription>
          </CardHeader>
          <CardContent className="p-4 sm:p-6">
            <div role="group" aria-label="نوع أمر الصرف" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {options.map(option => {
                const isActive = active === option.source;
                return (
                  <button key={option.source} type="button" disabled={!available[option.source]} aria-pressed={isActive}
                    onClick={() => setSelected(option.source)}
                    className={cn("group relative flex cursor-pointer items-start gap-3 overflow-hidden rounded-xl border p-3.5 text-right transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-55",
                      isActive ? option.active : cn("border-border bg-background hover:bg-slate-50/60 dark:hover:bg-slate-900/60", option.idle))}>
                    <span className={cn("shrink-0 rounded-lg p-2.5 transition-colors", isActive ? option.activeIcon : option.idleIcon)}><option.Icon className="size-5" /></span>
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={cn("block text-xs font-bold sm:text-sm", isActive ? option.activeTitle : "text-foreground")}>{option.title}</span>
                        {isActive && <span className={cn("size-2.5 shrink-0 animate-pulse rounded-full", option.dot)} />}
                      </span>
                      <span className={cn("block text-[11px] leading-relaxed", isActive ? option.activeDescription : "text-muted-foreground")}>
                        {available[option.source] ? option.description : "يتطلب صلاحية إنشاء هذا النوع من أوامر الصرف."}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </CardContent>
          <CardFooter className="flex justify-end gap-2 border-t border-border/40 p-4 sm:px-6 sm:py-4">
            <Button type="button" disabled={!active} onClick={next} className="gradient-primary h-11 w-full gap-2 rounded-xl px-6 font-bold text-white shadow-sm sm:w-auto">
              التالي <ArrowLeft className="size-4" />
            </Button>
          </CardFooter>
        </Card>
      </div>
    </DashboardLayout>
  );
}
