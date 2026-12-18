import { Loader2, Plus, Trash2, Wallet, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  seasonalExtraServiceCategoryIds,
  seasonalExtraServiceCategoryLabels,
  seasonalServiceIds,
  seasonalServices,
  type SeasonalExtraServiceCategory,
  type SeasonalExtraServiceItem,
  type SeasonalService,
} from "@shared/mawasim";

export interface StaffExtraServiceDraft {
  id: string;
  category: SeasonalExtraServiceCategory;
  title: string;
  quantity: number;
  unit: string;
  costSar: number;
  notes: string;
  approveNow: boolean;
}

export interface StaffExtraServiceDraftError {
  title?: string;
  quantity?: string;
  unit?: string;
  costSar?: string;
}

export function createStaffExtraServiceDraft(
  category: SeasonalExtraServiceCategory = "other",
  approveNow = true,
): StaffExtraServiceDraft {
  const isStandard = category !== "other";
  const meta = isStandard ? seasonalServices[category as SeasonalService] : null;
  return {
    id: `extra_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    category,
    title: meta?.label ?? "",
    quantity: 1,
    unit: meta?.unit ?? "خدمة",
    costSar: 0,
    notes: "",
    approveNow,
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
    const title = draft.title.trim();
    const unit = draft.unit.trim();
    const quantity = Number(draft.quantity);
    const costSar = Number(draft.costSar || 0);

    if (title.length < 2 || title.length > 160) {
      err.title = "أدخل وصف أو اسم الخدمة (حرفان على الأقل).";
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100_000) {
      err.quantity = "أدخل كمية موجبة صالحة.";
    }
    if (unit.length < 1 || unit.length > 40) {
      err.unit = "أدخل وحدة القياس.";
    }
    if (!Number.isFinite(costSar) || costSar < 0 || costSar > 1_000_000) {
      err.costSar = "أدخل تكلفة غير سالبة صالحة.";
    }

    if (Object.keys(err).length > 0) {
      fieldErrors[draft.id] = err;
    } else {
      items.push({
        id: draft.id,
        category: draft.category,
        title,
        quantity,
        unit,
        costHalalas: Math.round(costSar * 100),
        ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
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

function isStandardCategory(category: SeasonalExtraServiceCategory): category is SeasonalService {
  return (seasonalServiceIds as readonly string[]).includes(category);
}

export function MawasimExtraServicesEditor({
  drafts,
  onChange,
  existingCount = 0,
  showErrors = false,
  showApprovalToggle = true,
  disabled = false,
  hideHeader = false,
  addLabel = "إضافة خدمة إضافية",
  title = "إضافة خدمات إضافية",
  description = "أضف خدمات إضافية لهذا الطلب مع الكمية والوحدة والملاحظات.",
  onSaveOnly,
  savePending = false,
  saveLabel = "حفظ الخدمات الإضافية",
  className,
}: {
  drafts: StaffExtraServiceDraft[];
  onChange: (next: StaffExtraServiceDraft[]) => void;
  existingCount?: number;
  showErrors?: boolean;
  showApprovalToggle?: boolean;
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
  const canAddMore = existingCount + drafts.length < 20;

  const updateRow = (id: string, patch: Partial<StaffExtraServiceDraft>) => {
    onChange(drafts.map(row => (row.id === id ? { ...row, ...patch } : row)));
  };

  return (
    <div
      dir="rtl"
      className={cn(
        "space-y-3 rounded-xl border border-dashed border-amber-300/80 bg-amber-50/35 p-3.5 dark:border-amber-800/60 dark:bg-amber-950/15",
        className,
      )}
    >
      {!hideHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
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
            onClick={() => onChange([...drafts, createStaffExtraServiceDraft("other", showApprovalToggle)])}
            className="h-8 gap-1.5 rounded-xl border-amber-300 bg-background text-xs font-bold text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-200 cursor-pointer"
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
            const isStd = isStandardCategory(item.category);
            return (
              <div key={item.id} className="space-y-2.5 rounded-xl border border-border/70 bg-background p-3 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2">
                  <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                    خدمة إضافية جديدة #{idx + 1}
                  </span>
                  <div className="flex items-center gap-3">
                    {showApprovalToggle && (
                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-foreground">
                        <Checkbox
                          checked={item.approveNow}
                          disabled={disabled}
                          onCheckedChange={checked => updateRow(item.id, { approveNow: Boolean(checked) })}
                        />
                        <span>اعتمادها مباشرة</span>
                      </label>
                    )}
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

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">تصنيف الخدمة</Label>
                    <Select
                      value={item.category}
                      disabled={disabled}
                      onValueChange={val => {
                        const nextCat = val as SeasonalExtraServiceCategory;
                        if (isStandardCategory(nextCat)) {
                          const meta = seasonalServices[nextCat];
                          updateRow(item.id, {
                            category: nextCat,
                            title: meta.label,
                            unit: meta.unit,
                          });
                        } else {
                          const prevStdLabel = isStd ? seasonalServices[item.category as SeasonalService].label : "";
                          updateRow(item.id, {
                            category: nextCat,
                            title: item.title === prevStdLabel ? "" : item.title,
                            unit: item.unit || "خدمة",
                          });
                        }
                      }}
                    >
                      <SelectTrigger aria-label="تصنيف الخدمة الإضافية" className="h-9 w-full rounded-lg bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {seasonalExtraServiceCategoryIds.map(cat => (
                          <SelectItem key={cat} value={cat}>
                            {seasonalExtraServiceCategoryLabels[cat]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">اسم / وصف الخدمة *</Label>
                    <Input
                      value={item.title}
                      disabled={disabled}
                      maxLength={160}
                      placeholder="مثال: توفير مكيفات أو صيانة إضافية"
                      aria-invalid={Boolean(rowErr?.title)}
                      className="h-9 rounded-lg bg-background text-xs"
                      onChange={event => updateRow(item.id, { title: event.target.value })}
                    />
                    {rowErr?.title && (
                      <p role="alert" className="text-[11px] text-destructive">{rowErr.title}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">الكمية *</Label>
                    <Input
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
                    <Label className="text-xs font-semibold">الوحدة *</Label>
                    <Input
                      value={item.unit}
                      disabled={disabled}
                      maxLength={40}
                      placeholder="مثال: قطعة، مسجد، كرتون"
                      aria-invalid={Boolean(rowErr?.unit)}
                      className="h-9 rounded-lg bg-background text-xs"
                      onChange={event => updateRow(item.id, { unit: event.target.value })}
                    />
                    {rowErr?.unit && (
                      <p role="alert" className="text-[11px] text-destructive">{rowErr.unit}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">التكلفة التقديرية (ريال)</Label>
                    <Input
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

                <div className="space-y-1">
                  <Label className="text-xs font-semibold">ملاحظات (اختياري)</Label>
                  <Input
                    value={item.notes}
                    disabled={disabled}
                    maxLength={500}
                    placeholder="تفاصيل إضافية حول هذه الخدمة..."
                    className="h-9 rounded-lg bg-background text-xs"
                    onChange={event => updateRow(item.id, { notes: event.target.value })}
                  />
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
                  onClick={() => onChange([...drafts, createStaffExtraServiceDraft("other", showApprovalToggle)])}
                  className="h-8 gap-1.5 rounded-xl border-amber-300 bg-background text-xs font-bold text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-200 cursor-pointer"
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
                  className="gap-1.5 rounded-xl border-amber-400 bg-background text-xs font-bold text-amber-900 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-200 cursor-pointer"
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
