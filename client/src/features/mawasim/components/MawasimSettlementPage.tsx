import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { skipToken } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/routers";
import DashboardLayout from "@/components/DashboardLayout";
import { useAuth } from "@/_core/hooks/useAuth";
import { usePermission } from "@/hooks/usePermission";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MawasimSupplierSelect } from "./MawasimSupplierSelect";
import { MawasimWaterBalance } from "./MawasimWaterBalance";
import { readSettlementSelection, type SettlementSelection } from "../utils/settlementSelection";
import { trpc } from "@/lib/trpc";

export type MawasimSettlementDraft = inferRouterOutputs<AppRouter>["mawasim"]["settlementDraft"];

export function MawasimSettlementPage({ seasonId, stockOnly, backUrl, entryPoint, renderOrder }: {
  seasonId: number;
  stockOnly: boolean;
  backUrl?: string;
  entryPoint?: "direct";
  renderOrder: (selection: SettlementSelection, draft: MawasimSettlementDraft, backUrl: string) => ReactNode;
}) {
  const { user, loading } = useAuth();
  const canManageStock = usePermission("mawasim.manage");
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const validSeason = Number.isSafeInteger(seasonId) && seasonId > 0;
  const tabUrl = validSeason ? `/mawasim?seasonId=${seasonId}&tab=disbursements` : "/mawasim";
  const selection = validSeason && !stockOnly ? readSettlementSelection(user?.id, seasonId) : undefined;
  const draft = trpc.mawasim.settlementDraft.useQuery(selection ? { ...selection, entryPoint } : skipToken, { enabled: Boolean(selection), retry: false });

  if (selection && draft.data && !draft.isError) return renderOrder(selection, draft.data, backUrl ?? tabUrl);

  return (
    <DashboardLayout tabletNavigation>
      <div className="mx-auto max-w-5xl p-4 sm:p-6" dir="rtl">
        {loading ? <p role="status">جاري تحميل بيانات مواسم…</p> : stockOnly && validSeason ? (
          <Card className="border-border/60 shadow-xs">
            <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
              <CardTitle className="text-base">رصيد السقيا المسبق</CardTitle>
              <Button asChild variant="outline"><Link href={tabUrl}>العودة إلى أوامر الإغلاق</Link></Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="max-w-lg"><MawasimSupplierSelect seasonId={seasonId} supplierId={supplierId} onChange={setSupplierId} /></div>
              {supplierId && <MawasimWaterBalance key={supplierId} seasonId={seasonId} supplierId={supplierId} canManage={canManageStock} />}
            </CardContent>
          </Card>
        ) : (
          <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 py-5">
            {selection && !draft.isError ? <p role="status">جاري تعبئة أمر الصرف من أوامر الإغلاق…</p>
              : <p role="alert">{draft.error?.message || "اختر أوامر الإغلاق في مواسم أولاً لتعبئة أمر الصرف."}</p>}
            <Button asChild variant="outline"><Link href={backUrl ?? tabUrl}>{backUrl ? "العودة إلى أوامر الإغلاق" : "العودة إلى مواسم"}</Link></Button>
          </CardContent></Card>
        )}
      </div>
    </DashboardLayout>
  );
}
