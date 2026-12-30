import { z } from "zod";
import type { RexField, RexValue } from "./siraj-agent.contract";

export const attachmentLimit = 5 * 1024 * 1024;
export const attachmentInput = z.object({
  name: z.string().trim().min(1).max(180),
  mimeType: z.string().max(100),
  data: z.base64().min(8).max(4 * Math.ceil(attachmentLimit / 3)),
  fieldKey: z.string().min(1).max(150).optional(),
}).strict();

export const rexConversationId = z.string().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/);

export const historyInput = z.array(z.object({ id: rexConversationId, revision: z.int().nonnegative() })).max(30);
export const historyPageInput = z.object({
  beforeUpdatedAt: z.int().nonnegative(),
  beforeId: rexConversationId,
  limit: z.int().min(1).max(50).default(20),
}).strict();
export const importHistoryInput = z.array(z.object({
  id: rexConversationId, title: z.string().max(64), updatedAt: z.number().nonnegative(), userNamed: z.boolean().optional(),
  sessionId: z.uuid().optional(), messageId: z.uuid().optional(),
  entries: z.array(z.object({ text: z.string().max(40_000), role: z.enum(["user", "assistant"]) })).min(1).max(100),
})).max(3);
export const renameHistoryInput = z.object({ id: rexConversationId, title: z.string().trim().min(1).max(64) });

export const speechInput = z.object({ sessionId: z.uuid(), messageId: z.uuid() }).strict();

export const speechDelivery = speechInput.extend({ playback: z.enum(["continuous", "buffered"]).optional() });

export const turnInput = z.object({
  conversationId: rexConversationId.optional(),
  label: z.string().max(240).optional(),
  sessionId: z.uuid().optional(),
  messageId: z.uuid().optional(),
  text: z.string().trim().min(1).max(900).optional(),
  choice: z.string().max(40).optional(),
  confirmation: z.uuid().optional(),
  cancel: z.literal(true).optional(),
  edit: z.literal(true).optional(),
  back: z.literal(true).optional(),
  location: z.string().max(64).optional(),
  formVersion: z.literal(1).optional(),
  mosqueFormVersion: z.literal(1).optional(),
  surface: z.enum(["web", "mobile"]).optional(),
  answers: z.record(z.string().min(1).max(150), z.union([z.string().max(900), z.number(), z.boolean()]))
    .refine(answers => Object.keys(answers).length <= 120).optional(),
  attachment: attachmentInput.optional(),
}).strict().refine(input => [input.text, input.choice, input.confirmation, input.cancel, input.edit, input.back, input.location, input.attachment || (!input.back && input.answers)].filter(Boolean).length === 1)
  .refine(input => !input.attachment || !input.answers || Boolean(input.attachment.fieldKey));

export const transcriptionInput = z.object({
  mimeType: z.enum(["audio/mp4", "audio/webm", "audio/ogg", "audio/wav"]),
  audio: z.base64().min(16).max(2_800_000),
}).strict();

export const digits = (value: string) => value.replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) - (c >= "۰" ? 0x6f0 : 0x660)));
export const normalize = (value: string) => digits(value).toLowerCase()
  .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .replace(/[ً-ٟـ]/g, "").replace(/[^a-z0-9\u0621-\u063a\u0641-\u064a\u0671-\u06d3]+/g, " ").trim();

export const stripAgentAddress = (text: string) => text.replace(/^(?:(?:لو سمحت|ممكن|(?:يا )?(?:(?:الوكيل )?(?:عمار|سراج)|الوكيل الذكي|ريكس))(?: |$))+/, "");

export function namedChoice<T>(raw: string, options: { value: T; labels: string[] }[]): T | undefined {
  const text = normalize(raw);
  const words = ` ${text} `;
  const matches = options.filter(option => option.labels.some(label => {
    const normalized = normalize(label);
    if (!normalized || /(?:^| )(?:نعم|لا|موافق)(?: |$)/.test(normalized)) return false;
    if (text === normalized) return true;
    const variants = [normalized, `ل${normalized}`, `ب${normalized}`, `و${normalized}`];
    if (normalized.startsWith("ال")) variants.push(`ل${normalized.slice(1)}`);
    return normalized.length >= 3 && variants.some(variant => words.includes(` ${variant} `)
      && !["بدون", "مو", "مش", "غير", "لا تختار"].some(negation => words.includes(` ${negation} ${variant} `)));
  }));
  return matches.length === 1 ? matches[0].value : undefined;
}

export function prefillValue(values: Record<string, RexValue>, field: RexField, text?: string) {
  if (!text || values[field.key] !== undefined) return;
  const value = readValue(field, text);
  if (value !== undefined) values[field.key] = value;
}

export const isCancel = (text: string) => /^(?:الغاء|الغاء المسوده|الغ الطلب|الغ العمليه|الغي الطلب|الغي|تراجع|cancel|ابدا من جديد)$/.test(normalize(text));
export const isConfirmation = (text: string) => /^(?:اكد التنفيذ|اكد الارسال|اوكد الارسال|نفذ الطلب|نفذ العمليه|نعم اكد الارسال|confirm)$/.test(normalize(text));

export function readValue(field: RexField, text: string, choice?: string): RexValue | undefined {
  if (field.optional && (choice === "skip" || (!choice && /^(?:تخطي|تجاوز|skip)$/.test(normalize(text))))) return field.skipValue ?? "";
  if (field.kind === "file" || field.kind === "location") return;
  if (field.choices) {
    if (choice) {
      const index = /^option-(\d+)$/.exec(choice)?.[1];
      return index === undefined ? undefined : field.choices[Number(index)]?.value;
    }
    const clean = normalize(text).replace(/^(?:الخيار|رقم) /, "");
    if (/^\d+$/.test(clean) && Number(clean) > 0 && Number(clean) <= field.choices.length) return field.choices[Number(clean) - 1]?.value;
    const matching = field.choices.filter(option => normalize(option.label) === clean);
    if (matching.length === 1) return matching[0].value;
    const partial = clean.length > 2 ? field.choices.filter(option => {
      const label = normalize(option.label);
      return label.includes(clean) || (label.length > 4 && clean.includes(label));
    }) : [];
    return partial.length === 1 ? partial[0].value : undefined;
  }
  if (choice) return;
  if (field.kind === "number") {
    const unit = /\(([^)]+)\)$/.exec(field.label)?.[1];
    const valueWithUnit = /^([+-]?[\d٬,٫.]+)\s+(.+)$/.exec(digits(text.trim()));
    const suppliedUnit = valueWithUnit && normalize(valueWithUnit[2]);
    const matchesUnit = suppliedUnit && (unit && suppliedUnit === normalize(unit)
      || (unit === "كرتون" && suppliedUnit === "كراتين")
      || (unit === "م²" && /^(?:م2|متر مربع|مترا مربعا)$/.test(suppliedUnit))
      || (field.label.endsWith("بالمتر") && /^(?:م|متر|مترا)$/.test(suppliedUnit)));
    const numeric = (valueWithUnit && matchesUnit ? valueWithUnit[1] : digits(text)).replace(/[٬,]/g, "").replace("٫", ".");
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(numeric)) return;
    const value = Number(numeric);
    if (!Number.isFinite(value) || (field.integer && !Number.isSafeInteger(value)) || (field.positive && value <= 0)) return;
    return value >= (field.min ?? -1e9) && value <= (field.max ?? 1e9) ? value : undefined;
  }
  if (field.kind === "email") {
    const value = z.email().max(254).safeParse(text);
    return value.success ? value.data.toLowerCase() : undefined;
  }
  if (field.kind === "phone") {
    const value = digits(text).replace(/[\s()-]/g, "").replace(/^(?:\+966|00966|966)(5)/, "0$1");
    return /^05\d{8}$/.test(value) ? value : undefined;
  }
  if (field.kind === "date") {
    const value = z.iso.date().safeParse(digits(text));
    return value.success ? value.data : undefined;
  }
  const value = text.trim();
  return value.length >= (field.min ?? 1) && value.length <= (field.max ?? 900) ? value : undefined;
}

export function validRecording(mime: string, audio: Buffer) {
  if (audio.length < 16) return false;
  if (mime === "audio/mp4") return audio.toString("ascii", 4, 8) === "ftyp";
  if (mime === "audio/webm") return audio.readUInt32BE(0) === 0x1a45dfa3;
  if (mime === "audio/ogg") return audio.toString("ascii", 0, 4) === "OggS";
  return audio.toString("ascii", 0, 4) === "RIFF" && audio.toString("ascii", 8, 12) === "WAVE";
}
