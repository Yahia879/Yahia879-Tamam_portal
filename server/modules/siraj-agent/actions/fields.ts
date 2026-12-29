import type { RexDraft, RexField, RexStep, RexValue } from "../siraj-agent.contract";
import { booleanOptions } from "../siraj-agent.contract";

export const select = (key: string, label: string, choices: NonNullable<RexField["choices"]>, question?: string): RexField =>
  ({ key, label, choices, question });

export const ask = (field: RexField, fields?: RexField[]): RexStep => ({ kind: "field", field, fields });

export function conditionsText(value: unknown): string {
  if (Array.isArray(value)) return value.filter(item => typeof item === "string").join("\n");
  if (typeof value !== "string") return "";
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) || typeof parsed === "string") return conditionsText(parsed);
  } catch {
    return value;
  }
  return value;
}

export function missingField(fields: RexField[], values: RexDraft["values"]) {
  return fields.find(field => {
    const value = values[field.key];
    if (value === undefined) return true;
    if (field.optional && value === (field.skipValue ?? "")) return false;
    if (field.choices) return !field.choices.some(option => option.value === value);
    if (field.kind === "number") {
      return typeof value !== "number" || (field.positive && value <= 0) || value < (field.min ?? -1e9) || value > (field.max ?? 1e9)
        || Boolean(field.integer && !Number.isSafeInteger(value));
    }
    return typeof value !== "string" || value.length < (field.min ?? 1) || value.length > (field.max ?? 900);
  });
}

export function summary(fields: RexField[], values: Record<string, RexValue>, includeSkipped = false) {
  return fields.flatMap(field => {
    const value = values[field.key];
    if (value === undefined || value === "" || (field.optional && value === field.skipValue)) {
      return includeSkipped ? [`${field.label}: لم يُدخل`] : [];
    }
    const label = field.choices?.find(option => option.value === value)?.label ?? (typeof value === "boolean" ? (value ? "نعم" : "لا") : String(value));
    return [`${field.label}: ${label}`];
  }).join("\n");
}

export function configField(field: {
  id: string; label: string; type: string; required: boolean; helpText?: string; placeholder?: string;
  options?: { value: string; label: string }[]; maxRating?: number;
}, prefix: string): RexField {
  const question = [field.helpText, field.placeholder === field.helpText ? undefined : field.placeholder].filter(Boolean).join("\n");
  const props = { key: prefix + field.id, label: field.label, optional: !field.required, question };
  if (field.type === "file") return { ...props, kind: "file" };
  if (field.type === "checkbox") {
    return { ...props, choices: booleanOptions, ...(field.required ? { choices: [booleanOptions[0]] } : {}) };
  }
  if (field.type === "select" || field.type === "radio") return { ...props, choices: field.options ?? [] };
  if (field.type === "rating") return { ...props, kind: "number", min: 1, max: Math.min(10, field.maxRating ?? 5), integer: true };
  if (field.type === "number") return { ...props, kind: "number", min: field.required ? 0.01 : 0 };
  if (field.type === "email" || field.type === "phone" || field.type === "date") return { ...props, kind: field.type };
  return { ...props, multiline: field.type === "textarea", max: field.type === "textarea" ? 900 : 250 };
}
