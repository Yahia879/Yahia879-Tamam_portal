import { Input } from "@/components/ui/input";
import { QUOTATION_UNIT_MAX_LENGTH } from "@shared/quotationUnits";

export function QuotationUnitInput({ itemName, unit, onChange }: {
  itemName: string;
  unit: string;
  onChange: (unit: string) => void;
}) {
  return (
    <Input
      aria-label={`وحدة ${itemName}`}
      value={unit}
      onChange={event => onChange(event.target.value)}
      maxLength={QUOTATION_UNIT_MAX_LENGTH}
      placeholder="الوحدة"
      className="h-10 text-center font-medium max-md:text-base"
    />
  );
}
