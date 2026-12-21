import { useId } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { trpc } from "@/lib/trpc";

export function MawasimSupplierSelect({ seasonId, supplierId, onChange, disabled }: {
  seasonId: number;
  supplierId: number | null;
  onChange: (id: number | null) => void;
  disabled?: boolean;
}) {
  const fieldId = useId();
  const { data: suppliers = [], isLoading, isError } = trpc.mawasim.paymentSuppliers.useQuery({ seasonId });
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={fieldId} className="text-xs font-bold">المورد أو المقاول</Label>
      <Select value={supplierId?.toString() ?? "none"} onValueChange={value => onChange(value === "none" ? null : Number(value))} disabled={disabled || isLoading || isError}>
        <SelectTrigger id={fieldId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">اختر من سجل الموردين</SelectItem>
          {suppliers.map(supplier => (
            <SelectItem key={supplier.id} value={String(supplier.id)}>
              {supplier.name} <bdi className="text-xs text-muted-foreground">{supplier.commercialRegister}</bdi>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {isLoading && <p className="text-xs text-muted-foreground">جاري تحميل الموردين…</p>}
      {isError && <p role="alert" className="text-xs text-destructive">تعذّر تحميل سجل الموردين.</p>}
      {!isLoading && !isError && !suppliers.length && <p className="text-xs text-muted-foreground">لا توجد جهات متاحة في سجل الموردين.</p>}
    </div>
  );
}
