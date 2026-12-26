import { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, ClipboardList, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LocationPicker } from "@/components/LocationPicker";
import { CITY_COORDINATES } from "@/components/MosqueFormFields";
import { isRexFieldVisible, mosqueFormSections, type RexForm, type RexValue } from "../../../../server/modules/rex/rex.contract";
import { readMosqueMapPoint } from "../../../../shared/mosqueRegistration";

type Values = Record<string, RexValue>;

interface RequestFormProps {
  form: RexForm;
  busy: boolean;
  onSubmit: (values: Values) => void;
  onBack: (values: Values) => void;
  onFile: (key: string, file: File, values: Values) => void;
}

export function RexRequestForm({ form, busy, onSubmit, onBack, onFile }: RequestFormProps) {
  const mosque = form.mode === "mosque";
  const [values, setValues] = useState<Values>(() => Object.fromEntries(
    form.fields.filter(field => field.value !== undefined).map(field => [field.key, field.value!]),
  ));
  const [showOptional, setShowOptional] = useState(() => mosque && form.fields.some(field => field.optional && (field.error || (field.value !== undefined && field.value !== ""))));
  const previousFields = useRef(form.fields);
  useEffect(() => {
    if (!mosque || previousFields.current === form.fields) return;
    const previous = new Map(previousFields.current.map(field => [field.key, field.value ?? ""]));
    previousFields.current = form.fields;
    setValues(current => {
      const next = { ...current };
      for (const field of form.fields) {
        const old = previous.get(field.key) ?? "";
        if ((current[field.key] ?? "") === old && (field.value ?? "") !== old) next[field.key] = field.value ?? "";
      }
      return next;
    });
  }, [form.fields, mosque]);
  const visible = form.fields.filter(field => isRexFieldVisible(field, values));
  const required = visible.filter(field => !field.optional
    || (field.key === "mosqueId" && form.requiredMosqueFor?.includes(String(values.program))));
  const optional = visible.filter(field => !required.includes(field));
  const filled = (key: string) => values[key] !== undefined && String(values[key]).trim() !== "";
  const completed = visible.filter(field => filled(field.key));
  const remaining = required.filter(field => !filled(field.key));
  const submit = () => Object.fromEntries(visible.filter(field => field.kind !== "file")
    .map(field => [field.key, values[field.key] ?? ""]));
  const rendered = form.mode === "selection" || showOptional ? visible : required;
  const groups = mosque ? Object.entries(mosqueFormSections).map(([section, label]) => ({ label, fields: rendered.filter(field => field.section === section) }))
    : [{ label: "", fields: rendered }];
  const control = "min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-emerald-600";

  return (
    <form aria-label={mosque ? "مسودة تسجيل مسجد" : "مسودة طلب الخدمة"} dir="rtl" className="space-y-4 rounded-2xl border border-emerald-900/10 bg-background p-4 shadow-sm"
      onSubmit={event => { event.preventDefault(); if (!busy) onSubmit(submit()); }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-bold"><ClipboardList className="size-4 text-emerald-700" />
          {mosque ? "تسجيل مسجد جديد" : form.mode === "selection" ? "اختيار الخدمة والمسجد" : "بيانات الطلب"}
        </h3>
        <span className="text-xs text-muted-foreground">{required.length - remaining.length} من {required.length} إلزامية مكتملة</span>
      </div>
      {(completed.length > 0 || remaining.length > 0) && (
        <div className="grid gap-2 rounded-xl bg-muted/60 p-3 text-xs sm:grid-cols-2">
          <div><strong className="text-emerald-700">تمت تعبئتها</strong><p className="mt-1 break-words">{completed.map(field => field.label).join("، ") || "—"}</p></div>
          <div><strong>الإلزامية المتبقية</strong><p className="mt-1 break-words">{remaining.map(field => field.label).join("، ") || "مكتملة"}</p></div>
        </div>
      )}
      {(form.mode === "details" || mosque) && optional.length > 0 && (
        <Button type="button" variant="ghost" size="sm" aria-expanded={showOptional} onClick={() => setShowOptional(value => !value)}>
          {showOptional ? "إخفاء الحقول الاختيارية" : `الحقول الاختيارية (${optional.length})`}
        </Button>
      )}
      {groups.filter(group => group.fields.length).map(group => <fieldset key={group.label} disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        {group.label && <legend className="mb-2 text-sm font-bold text-emerald-800 dark:text-emerald-200">{group.label}</legend>}
        {group.fields.map(field => {
          const value = values[field.key];
          const change = (value: RexValue) => setValues(previous => {
            const next = { ...previous, [field.key]: value };
            if (mosque && field.key === "city" && previous.city !== value) next.location = "";
            if (field.key === "hasPrayerHall" && value !== true) {
              for (const item of form.fields) if (item.visibleWhen?.key === field.key) delete next[item.key];
            }
            return next;
          });
          const fieldId = `agent-form-${field.key}`;
          return (
            <div key={field.key} className={field.multiline || field.kind === "file" || field.kind === "location" ? "min-w-0 space-y-1 sm:col-span-2" : "space-y-1"}>
              <label htmlFor={field.kind === "location" ? undefined : fieldId} className="block text-sm font-semibold">
                {field.label}{required.includes(field) && <span aria-hidden="true" className="me-1 text-destructive"> *</span>}
              </label>
              {field.question && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{field.question}</p>}
              {field.kind === "location" ? (
                <LocationPicker key={String(values.city ?? "")} selectionOnly className={busy ? "pointer-events-none" : undefined}
                  center={CITY_COORDINATES[String(values.city ?? "")]} value={readMosqueMapPoint(value)}
                  onChange={({ lat, lng }) => { if (!busy) change(`${lat},${lng}`); }} />
              ) : field.choices ? (
                <select id={fieldId} disabled={busy} className={control} value={field.choices.findIndex(choice => choice.value === value)}
                  onChange={event => change(field.choices?.[Number(event.target.value)]?.value ?? "")}>
                  <option value={-1}>اختر {field.label}</option>
                  {field.choices.map((choice, index) => <option value={index} key={index}>{choice.label}</option>)}
                </select>
              ) : field.kind === "file" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={fieldId} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                    <Paperclip className="size-4" /> {value ? "استبدال المرفق" : "إرفاق ملف"}
                  </label>
                  <input hidden id={fieldId} type="file" accept={form.attachment.accept} disabled={busy} onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) onFile(field.key, file, submit());
                  }} />
                  {value && <span className="break-all text-xs text-muted-foreground">{String(value)}</span>}
                </div>
              ) : field.multiline ? (
                <textarea id={fieldId} disabled={busy} className={control} rows={3} maxLength={field.max ?? 900}
                  value={String(value ?? "")} onChange={event => change(event.target.value)} />
              ) : (
                <input id={fieldId} disabled={busy} className={control} type={field.kind === "date" ? "date" : field.kind === "email" ? "email" : "text"}
                  inputMode={field.kind === "phone" ? "tel" : field.kind === "number" ? "decimal" : undefined}
                  maxLength={field.kind === "number" ? undefined : field.max ?? 900} value={String(value ?? "")} onChange={event => change(event.target.value)} />
              )}
              {field.error && <p className="text-xs text-destructive">{field.error}</p>}
            </div>
          );
        })}
      </fieldset>)}
      <div className="flex flex-wrap gap-2 border-t pt-3">
        {form.mode === "details" && <Button type="button" variant="outline" disabled={busy} onClick={() => onBack(submit())}><ArrowRight /> الخطوة السابقة</Button>}
        <Button type="submit" disabled={busy}><CheckCircle2 />{mosque ? "مراجعة تسجيل المسجد" : form.mode === "selection" ? "متابعة" : "مراجعة الطلب"}</Button>
      </div>
    </form>
  );
}
