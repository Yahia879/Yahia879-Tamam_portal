import { useState } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { canViewMawasimRequests } from "@shared/mawasimPermissions";
import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { MawasimGroupedOrdersPreview } from "./MawasimGroupedOrdersPreview";
import {
  MawasimWorkOrderGroupCards,
  requestGroupPrintPath,
} from "./MawasimWorkOrderGroupCards";

export function MawasimWorkOrderGroupsPage() {
  return (
    <DashboardLayout tabletNavigation>
      <main dir="rtl" className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
        <Button asChild variant="outline">
          <Link href="/mawasim">
            <ArrowRight className="size-4" /> رجوع إلى مواسم
          </Link>
        </Button>
        <h1 className="text-xl font-bold">أوامر العمل المجمّعة</h1>
        <MawasimWorkOrderGroupsPanel />
      </main>
    </DashboardLayout>
  );
}

export function MawasimWorkOrderGroupsPanel({
  collapsible = false,
}: {
  collapsible?: boolean;
}) {
  const { user } = useAuth();
  const permissions = trpc.permissions.getUserPermissions.useQuery(
    { userId: user?.id ?? 0 },
    { enabled: !!user }
  );
  const canView = canViewMawasimRequests(permissions.data ?? []);
  const [page, setPage] = useState(1);
  const groups = trpc.mawasim.workOrderGroups.useQuery(
    { page },
    { enabled: canView }
  );
  const currentPage = groups.data?.page ?? 1;
  const totalPages = groups.data?.totalPages ?? 1;

  return (
    <>
      {permissions.isLoading || (canView && groups.isLoading) ? (
        <p role="status">جارٍ تحميل الأوامر المجمّعة…</p>
      ) : !canView || groups.error ? (
        <p role="alert">
          {groups.error?.message ?? "ليس لديك صلاحية عرض أوامر العمل المجمّعة."}
        </p>
      ) : !groups.data?.groups.length ? (
        <p className="text-sm text-muted-foreground">
          لا توجد أوامر عمل مجمّعة محفوظة.
        </p>
      ) : collapsible ? (
        <MawasimWorkOrderGroupCards groups={groups.data.groups} />
      ) : (
        groups.data.groups.map(group => {
          const printPath = requestGroupPrintPath(group);
          return (
            <Card key={group.id} className="gap-4">
              <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <CardTitle className="text-base">
                    {group.orders.length.toLocaleString("ar-SA")} أمر عمل
                  </CardTitle>
                  {group.assigneeName && (
                    <p className="text-xs text-muted-foreground">
                      المكلّف {group.assigneeName}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">
                    {group.kind === "assignment"
                      ? "تكليف مجمّع"
                        : group.kind === "report" ? "تقرير أوامر العمل المدمج" : "دمج داخل الطلب"}
                  </Badge>
                  <time
                    dateTime={group.createdAt}
                    className="text-xs text-muted-foreground"
                  >
                    {new Date(group.createdAt).toLocaleDateString("ar-SA")}
                  </time>
                  {printPath && (
                    <Button asChild variant="outline" size="sm">
                      <Link href={printPath}>عرض التقرير للطباعة</Link>
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <MawasimGroupedOrdersPreview orders={group.orders} />
              </CardContent>
            </Card>
          );
        })
      )}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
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
        </div>
      )}
    </>
  );
}
