import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "wouter";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { trpc } from "@/lib/trpc";
import { MawasimSettlementCard } from "./MawasimSettlementCard";
import { DirectOrderProgress, mawasimDirectOrderSteps } from "@/features/disbursements/components/DirectOrderProgress";

export function MawasimSettlementSelectionPage({ initialSeasonId, backUrl }: {
  initialSeasonId: number;
  backUrl: string;
}) {
  const seasons = trpc.mawasim.settlementSeasons.useQuery(undefined, { retry: false });
  const [selectedSeasonId, setSelectedSeasonId] = useState(initialSeasonId);
  const season = seasons.data?.find(item => item.id === selectedSeasonId) ?? seasons.data?.[0];

  return (
    <DashboardLayout tabletNavigation>
      <div dir="rtl" className="mx-auto max-w-4xl space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link href={backUrl}><ArrowRight className="size-4" /> العودة إلى نوع أمر الصرف</Link>
        </Button>
        <DirectOrderProgress labels={mawasimDirectOrderSteps} firstStep={2} current={2} />
        <Card className="border-border/60 shadow-xs">
          <CardHeader><CardTitle className="text-base">إنشاء أمر صرف لبرنامج مواسم</CardTitle></CardHeader>
          <CardContent>
            {seasons.isLoading ? <p role="status">جاري تحميل المواسم…</p> : seasons.error ? (
              <p role="alert" className="text-destructive">{seasons.error.message}</p>
            ) : season ? (
              <Select value={String(season.id)} onValueChange={id => setSelectedSeasonId(Number(id))}>
                <SelectTrigger aria-label="الموسم" className="w-full sm:max-w-sm"><SelectValue /></SelectTrigger>
                <SelectContent dir="rtl">
                  {seasons.data?.map(item => <SelectItem key={item.id} value={String(item.id)}>{item.title} ({item.hijriYear} هـ)</SelectItem>)}
                </SelectContent>
              </Select>
            ) : <p className="text-sm text-muted-foreground">لا توجد مواسم متاحة لإنشاء أمر صرف.</p>}
          </CardContent>
        </Card>
        {season && !seasons.error && (
          <MawasimSettlementCard
            key={season.id}
            seasonId={season.id}
            entryPoint="direct"
          />
        )}
      </div>
    </DashboardLayout>
  );
}
