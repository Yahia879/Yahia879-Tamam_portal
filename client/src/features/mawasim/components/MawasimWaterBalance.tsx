import { useRef, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function MawasimWaterBalance({ seasonId, supplierId, canManage }: { seasonId: number; supplierId: number; canManage: boolean }) {
  const [quantity, setQuantity] = useState("");
  const [reference, setReference] = useState("");
  const submission = useRef<{ key: string; id: string } | undefined>(undefined);
  const utils = trpc.useUtils();
  const balance = trpc.mawasim.waterBalance.useQuery({ seasonId, supplierId });
  const purchase = trpc.mawasim.addWaterPurchase.useMutation({
    onSuccess: () => {
      submission.current = undefined;
      setQuantity("");
      setReference("");
      void utils.mawasim.waterBalance.invalidate({ seasonId, supplierId });
      toast.success("تم تسجيل كمية المياه المشتراة مسبقاً.");
    },
    onError: error => toast.error(error.message),
  });
  const cartons = Number(quantity);
  const canSave = Number.isInteger(cartons) && cartons > 0 && cartons <= 100_000_000 && reference.trim().length > 0 && !purchase.isPending;

  return (
    <section aria-label="رصيد السقيا المسبق" className="space-y-3 rounded-xl border bg-muted/25 p-4">
      <h3 className="text-sm font-bold">رصيد السقيا المشترى مسبقاً</h3>
      <p className="text-xs text-muted-foreground">يُخصم عدد الكراتين المسلّمة عند إغلاق أمر عمل مرتبط بهذا المورد. تقارير الرصيد المسبق لا تدخل دفعات الصرف.</p>
      {balance.isLoading && <p role="status" className="text-sm text-muted-foreground">جاري تحميل الرصيد…</p>}
      {balance.isError && <p role="alert" className="text-sm text-destructive">تعذّر تحميل رصيد السقيا.</p>}
      {balance.data && (
        <>
          <dl className="grid grid-cols-3 gap-2 text-sm">
            {([["المشترى", balance.data.purchased], ["المسلّم", balance.data.used], ["المتبقي", balance.data.remaining]] as const).map(([label, value]) => (
              <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-bold tabular-nums">{value.toLocaleString("ar-SA")} كرتون</dd></div>
            ))}
          </dl>
          {balance.data.purchases.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer font-semibold">آخر عمليات الشراء المسجّلة</summary>
              <ul className="mt-2 space-y-1">
                {balance.data.purchases.map(row => <li key={row.submissionId}>{row.reference} · {row.quantity.toLocaleString("ar-SA")} كرتون · <bdi>{row.createdAt.toLocaleDateString("ar-SA")}</bdi></li>)}
              </ul>
            </details>
          )}
        </>
      )}
      {canManage && (
        <form className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={event => {
          event.preventDefault();
          if (!canSave) return;
          const key = `${cartons}:${reference.trim()}`;
          if (submission.current?.key !== key) submission.current = { key, id: crypto.randomUUID() };
          purchase.mutate({ seasonId, supplierId, quantity: cartons, reference: reference.trim(), submissionId: submission.current.id });
        }}>
          <div className="space-y-2">
            <Label htmlFor="mawasim-water-purchase-quantity" className="text-xs">عدد الكراتين المشتراة</Label>
            <Input id="mawasim-water-purchase-quantity" type="number" min="1" max="100000000" step="1" required value={quantity} disabled={purchase.isPending} onChange={event => setQuantity(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="mawasim-water-purchase-reference" className="text-xs">مرجع الشراء</Label>
            <Input id="mawasim-water-purchase-reference" maxLength={160} required value={reference} disabled={purchase.isPending} onChange={event => setReference(event.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={!canSave}>{purchase.isPending ? "جاري التسجيل…" : "إضافة إلى الرصيد"}</Button>
        </form>
      )}
    </section>
  );
}
