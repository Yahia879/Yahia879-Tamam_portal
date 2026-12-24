import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type UnitCategory = { type: string; name: string; nameAr?: string | null };
export type BoqUnitOption = { value: string; label: string };

export function getBoqUnitOptions(
  categories: readonly UnitCategory[]
): BoqUnitOption[] {
  return categories
    .filter(category => category.type === "boq_unit")
    .map(category => ({
      value: category.name,
      label: category.nameAr || category.name,
    }));
}

export function BoqUnitPicker({
  value,
  options,
  onChange,
  id,
  label,
  maxLength,
  disabled,
  className,
}: {
  value: string;
  options: readonly BoqUnitOption[];
  onChange: (unit: string) => void;
  id?: string;
  label?: string;
  maxLength?: number;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const typedUnit = search.trim();
  const filter = typedUnit.toLowerCase();
  const matchingUnits = options.filter(
    option =>
      (maxLength === undefined || option.label.length <= maxLength) &&
      (option.label.toLowerCase().includes(filter) ||
        option.value.toLowerCase().includes(filter))
  );

  function changeOpen(next: boolean) {
    if (!next) setSearch("");
    setOpen(next);
  }

  function choose(unit: string) {
    onChange(unit);
    changeOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          id={id}
          variant="outline"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "w-full min-w-0 justify-between bg-background font-normal",
            className
          )}
        >
          <span className="truncate">{value || "اختر أو اكتب الوحدة"}</span>
          <ChevronsUpDown
            aria-hidden="true"
            className="size-4 shrink-0 opacity-50"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[200px] p-0" align="start" dir="rtl">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="بحث أو كتابة وحدة..."
            value={search}
            onValueChange={setSearch}
            maxLength={maxLength}
          />
          <CommandList>
            {matchingUnits.length ? (
              <CommandGroup>
                {matchingUnits.map(unit => (
                  <CommandItem
                    key={unit.value}
                    value={unit.value}
                    onSelect={() => choose(unit.label)}
                  >
                    <Check
                      aria-hidden="true"
                      className={cn(
                        "size-4",
                        value === unit.label ? "opacity-100" : "opacity-0"
                      )}
                    />
                    {unit.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : typedUnit ? (
              <CommandGroup heading="لا توجد وحدة بهذا الاسم">
                <CommandItem
                  value={typedUnit}
                  onSelect={() => choose(typedUnit)}
                >
                  استخدام «{typedUnit}»
                </CommandItem>
              </CommandGroup>
            ) : (
              <CommandEmpty>لا توجد وحدات متاحة.</CommandEmpty>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
