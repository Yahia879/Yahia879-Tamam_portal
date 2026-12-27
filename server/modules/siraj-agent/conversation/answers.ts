import { isRexFieldVisible, type RexDraft, type RexField, type RexValue } from "../siraj-agent.contract";
import { extractFormAnswers } from "../providers/gemini-model";
import { namedChoice, normalize, readValue } from "../siraj-agent.validation";

const manual = new Set(["terms", "pledge", "start", "rex-edit-field"]);
const aliases: Record<string, string[]> = {
  program: ["نوع الخدمة", "الخدمة", "البرنامج"],
  mosqueId: ["المسجد", "اسم المسجد"], mosque: ["المسجد", "اسم المسجد"],
  name: ["اسم المسجد", "اسمه", "باسم"], city: ["المدينة", "مدينة", "في مدينة"],
  mosqueType: ["نوع المسجد", "النوع"], capacity: ["السعة", "عدد المصلين", "يتسع ل"],
  menLength: ["طول المسجد", "الطول", "طوله"], menWidth: ["عرض المسجد", "العرض", "عرضه"],
  hasPrayerHall: ["مصلى النساء", "وجود مصلى للنساء"],
  womenLength: ["طول مصلى النساء"], womenWidth: ["عرض مصلى النساء"],
  description: ["الوصف", "وصف التذكرة", "نص الرد"],
};
const labelOf = (field: RexField) => [field.label.replace(/\s*\([^)]*\)\s*$/, ""), ...(aliases[field.key] ?? [])];
const segments = (text: string) => text.split(/[،؛;\n]|[,.](?=\s)|\s+و(?=(?:ال|اسم |عدد |طول |عرض |طوله |عرضه ))/).map(part => part.trim()).filter(Boolean);
const numericValue = (raw: string) => raw.trim().replace(/\s*(?:متر(?:ًا|ا)?|مصل(?:ٍ|ي|ية|ين)?|سنوات|سنة|شخص|م)\s*$/, "");

function extractLocal(text: string, fields: RexField[]) {
  const answers: Record<string, RexValue> = Object.create(null);
  for (const field of fields) {
    for (const part of segments(text)) {
      const label = labelOf(field).find(candidate => normalize(part).startsWith(normalize(candidate) + " "));
      if (!label) continue;
      const raw = part.slice(label.length).replace(/^[\s:：=–-]+/, "").replace(/^(?:هو|هي)\s+/, "");
      const value = readValue(field, field.kind === "number" ? numericValue(raw) : raw);
      if (value !== undefined) answers[field.key] = value;
    }
    if (answers[field.key] !== undefined || !field.choices || field.choices.every(option => typeof option.value === "boolean")) continue;
    const value = namedChoice(text, field.choices.map(option => ({ value: option.value, labels: [option.label, option.label.split(" – ")[0]!] })));
    if (value !== undefined) answers[field.key] = value;
  }
  return answers;
}

export const hasCombinedAnswer = (text: string) => segments(text).length > 1 || /[:：=]/.test(text)
  || /\sو(?:مدينة|بمدينة|السعة|الطول|العرض|طوله|عرضه|الحي|نوع|عدد|الوصف|المسجد)(?:\s|$)/.test(text);

export async function collectAnswers(text: string, fields: RexField[], draft: RexDraft, current?: RexField, allowModel = false) {
  const eligible = fields.filter(field => !manual.has(field.key) && field.kind !== "file" && field.kind !== "location"
    && (field.key === current?.key || draft.values[field.key] === undefined));
  const local = extractLocal(text, eligible);
  const active = eligible.filter(field => isRexFieldVisible(field, { ...draft.values, ...local }));
  const remaining = active.filter(field => local[field.key] === undefined);
  const locallyCovered = Object.keys(local).length >= segments(text).length;
  const natural = allowModel && remaining.length && !locallyCovered && (hasCombinedAnswer(text)
    || Boolean(current && (current.choices || current.kind) && readValue(current, text) === undefined))
    ? await extractFormAnswers(text, remaining, current?.key) : {};
  const answers = { ...natural, ...local };
  if (current && active.some(field => field.key === current.key) && answers[current.key] === undefined) {
    const otherField = active.some(field => field.key !== current.key && segments(text).some(part =>
      labelOf(field).some(label => normalize(part).startsWith(normalize(label) + " "))));
    const value = !hasCombinedAnswer(text) || (!Object.keys(answers).length && !otherField)
      ? readValue(current, current.kind === "number" ? numericValue(text) : text) : undefined;
    if (value !== undefined) answers[current.key] = value;
  }
  return Object.fromEntries(active.flatMap(field =>
    answers[field.key] === undefined ? [] : [[field.key, answers[field.key]]]));
}
