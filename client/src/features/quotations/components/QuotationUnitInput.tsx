import { BoqUnitPicker, type BoqUnitOption } from "@/components/BoqUnitPicker";
import { QUOTATION_UNIT_MAX_LENGTH } from "@shared/quotationUnits";

export function QuotationUnitInput({
  itemName,
  unit,
  options,
  disabled,
  onChange,
}: {
  itemName: string;
  unit: string;
  options: readonly BoqUnitOption[];
  disabled?: boolean;
  onChange: (unit: string) => void;
}) {
  return (
    <BoqUnitPicker
      label={`وحدة ${itemName}`}
      value={unit}
      options={options}
      disabled={disabled}
      onChange={onChange}
      maxLength={QUOTATION_UNIT_MAX_LENGTH}
    />
  );
}
