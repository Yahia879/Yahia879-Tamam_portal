import { Loader2, Plus, Trash2, Wallet, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  seasonalServices,
  type SeasonalExtraServiceItem,
  type SeasonalService,
} from "@shared/mawasim";

export interface StaffExtraServiceDraft {
  id: string;
  category: SeasonalService;
  quantity: number;
  costSar: number;
  approveNow: boolean;
}

export interface StaffExtraServiceDraftError {
  quantity?: string;
  costSar?: string;
}

export function createStaffExtraServiceDraft(category: SeasonalService): StaffExtraServiceDraft {
  return {
    id: `extra_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    category,
    quantity: 1,
    costSar: 0,
    approveNow: true,
  };
}

export function validateStaffExtraServiceDrafts(
  drafts: ReadonlyArray<StaffExtraServiceDraft>,
  existingCount = 0,
) {
  const fieldErrors: Record<string, StaffExtraServiceDraftError> = {};
  const items: SeasonalExtraServiceItem[] = [];
  const approvedIds: string[] = [];

  for (const draft of drafts) {
    const err: StaffExtraServiceDraftError = {};
    const { quantity, costSar } = draft;

    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100_000) {
      err.quantity = "أدخل كمية موجبة صالحة.";
    }
    if (!Number.isFinite(costSar) || costSar < 0 || costSar > 1_000_000) {
      err.costSar = "أدخل تكلفة غير سالبة صالحة.";
    }

    if (Object.keys(err).length > 0) {
      fieldErrors[draft.id] = err;
    } else {
      const { label, unit } = seasonalServices[draft.category];
      items.push({
        id: draft.id,
        category: draft.category,
        title: label,
        quantity,
        unit,
        costHalalas: Math.round(costSar * 100),
      });
      if (draft.approveNow) approvedIds.push(draft.id);
    }
  }

  const limitError =
    existingCount + drafts.length > 20
      ? "الحد الأقصى للخدمات الإضافية في الطلب هو ٢٠ خدمة."
      : undefined;

  return {
    valid: Object.keys(fieldErrors).length === 0 && !limitError,
    fieldErrors,
    limitError,
    items,
    approvedIds,
  };
}

export function MawasimExtraServicesEditor({
  drafts,
  onChange,
  availableCategories,
  existingCount = 0,
  showErrors = false,
  disabled = false,
  hideHeader = false,
  addLabel = "إضافة خدمة إضافية",
  title = "إضافة خدمات إضافية",
  description = "اختر الخدمة وأدخل الكمية والتكلفة التقديرية.",
  onSaveOnly,
  savePending = false,
  saveLabel = "حفظ الخدمات الإضافية",
  className,
}: {
  drafts: StaffExtraServiceDraft[];
  onChange: (next: StaffExtraServiceDraft[]) => void;
  availableCategories: readonly SeasonalService[];
  existingCount?: number;
  showErrors?: boolean;
  disabled?: boolean;
  hideHeader?: boolean;
  addLabel?: string;
  title?: string;
  description?: string;
  onSaveOnly?: () => void;
  savePending?: boolean;
  saveLabel?: string;
  className?: string;
}) {
  const validation = validateStaffExtraServiceDrafts(drafts, existingCount);
  const nextCategory = availableCategories.find(service => !drafts.some(row => row.category === service));
  const canAddMore = nextCategory !== undefined && existingCount + drafts.length < 20;

  const addDraft = () => {
    if (nextCategory !== undefined) onChange([...drafts, createStaffExtraServiceDraft(nextCategory)]);
  };

  const updateRow = (id: string, patch: Partial<StaffExtraServiceDraft>) => {
    onChange(drafts.map(row => (row.id === id ? { ...row, ...patch } : row)));
  };

  return (
    <div
      dir="rtl"
      className={cn(
        "space-y-3 rounded-xl border border-dashed border-primary/30 bg-primary/[0.02] p-3.5",
        className,
      )}
    >
      {!hideHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Wallet className="size-3.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground">{title}</p>
              <p className="text-[11px] text-muted-foreground">{description}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || !canAddMore}
            onClick={addDraft}
            className="h-8 gap-1.5 rounded-xl border-primary/30 bg-background text-xs font-bold text-primary hover:bg-primary/5 cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>{addLabel}</span>
          </Button>
        </div>
      )}

      {showErrors && validation.limitError && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {validation.limitError}
        </p>
      )}

      {drafts.length > 0 && (
        <div className="space-y-2.5">
          {drafts.map((item, idx) => {
            const rowErr = showErrors ? validation.fieldErrors[item.id] : undefined;

            return (
              <div key={item.id} className="space-y-2.5 rounded-xl border border-border/70 bg-background p-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2">
                  <span className="text-xs font-bold text-primary">
                    خدمة إضافية جديدة #{idx + 1}
                  </span>
                  <div className="flex items-center gap-3">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-foreground">
                      <Checkbox
                        checked={item.approveNow}
                        disabled={disabled}
                        onCheckedChange={checked => updateRow(item.id, { approveNow: Boolean(checked) })}
                      />
                      <span>اعتمادها مباشرة</span>
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() => onChange(drafts.filter(row => row.id !== item.id))}
                      className="h-7 gap-1 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                      <span>إزالة</span>
                    </Button>
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">تصنيف الخدمة</Label>
                    <Select
                      value={item.category}
                      disabled={disabled}
                      onValueChange={value => updateRow(item.id, { category: value as SeasonalService })}
                    >
                      <SelectTrigger aria-label="تصنيف الخدمة الإضافية" className="h-9 w-full rounded-lg bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {availableCategories
                          .filter(category => !drafts.some(row => row.id !== item.id && row.category === category))
                          .map(category => (
                            <SelectItem key={category} value={category}>
                              {seasonalServices[category].label}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={`${item.id}-quantity`} className="text-xs font-semibold">الكمية *</Label>
                    <Input
                      id={`${item.id}-quantity`}
                      type="number"
                      min="0.01"
                      step="any"
                      disabled={disabled}
                      value={item.quantity || ""}
                      aria-invalid={Boolean(rowErr?.quantity)}
                      className="h-9 rounded-lg bg-background text-xs tabular-nums"
                      onChange={event => updateRow(item.id, { quantity: Number(event.target.value) })}
                    />
                    {rowErr?.quantity && (
                      <p role="alert" className="text-[11px] text-destructive">{rowErr.quantity}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={`${item.id}-cost`} className="text-xs font-semibold">التكلفة التقديرية (ريال)</Label>
                    <Input
                      id={`${item.id}-cost`}
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={disabled}
                      value={item.costSar}
                      aria-invalid={Boolean(rowErr?.costSar)}
                      className="h-9 rounded-lg bg-background text-xs tabular-nums"
                      onChange={event => updateRow(item.id, { costSar: Math.max(0, Number(event.target.value) || 0) })}
                    />
                    {rowErr?.costSar && (
                      <p role="alert" className="text-[11px] text-destructive">{rowErr.costSar}</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {(hideHeader || onSaveOnly) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {hideHeader ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled || !canAddMore}
                  onClick={addDraft}
                  className="h-8 gap-1.5 rounded-xl border-primary/30 bg-background text-xs font-bold text-primary hover:bg-primary/5 cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  <span>{addLabel}</span>
                </Button>
              ) : <span />}
              {onSaveOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled || savePending}
                  onClick={onSaveOnly}
                  className="gap-1.5 rounded-xl border-primary/35 bg-background text-xs font-bold text-primary hover:bg-primary/5 cursor-pointer"
                >
                  {savePending ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                  <span>{saveLabel}</span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
