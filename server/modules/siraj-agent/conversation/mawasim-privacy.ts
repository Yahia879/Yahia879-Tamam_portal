import type { RexDraft } from "../siraj-agent.contract";
import { normalize } from "../siraj-agent.validation";

export const mawasimStockReply = "تقدر تطّلع على أسماء المواسم وخدماتها. أرصدة الخدمات والكميات المتبقية خاصة بإدارة البرنامج.";
export const mawasimQuantityPrompt = "يرجى إدخال رقم موجب.";

export function isMawasimDraft(draft?: Pick<RexDraft, "intent" | "values">) {
  return draft?.intent === "mawasim" || draft?.values.program === "mawasim" || draft?.values.program === "mwasim";
}

export function asksAboutMawasimStock(text: string, inMawasim: boolean) {
  if (!inMawasim && !/(?:^| )(?:[وبفل]{0,2}(?:مواسم|المواسم|الموسم|موسم)|للموسم|للمواسم)(?: |$)/.test(text)) return false;
  if (/(?:^| )(?:رصيد|الرصيد|مخزون|المخزون|المتبقيه?|المتبقيات|متبقي|باقي|بقي|تبقي)(?: |$)/.test(text)) return true;
  const quantity = /(?:^| )(?:كم|كميه|الكميه|كميات|الكميات|السعه|سعه|اجمالي|الاجمالي)(?: |$)/;
  if (quantity.test(text) && /(?:متوفر|متاح|مستهلك|مخصص)/.test(text)) return true;
  return /(?:^| )كم(?: |$)/.test(text)
    && /(?:^| )(?:كرتون|كراتين|وحده|وحدات|متر|امتار)(?: |$)/.test(text)
    && !/(?:اطلب|اقدم|طلبت|طلبي|اعتماد|المسموح|احتاج)/.test(text);
}

// Earlier replies and resumed drafts can still contain the old generated stock copy.
export function hideMawasimStock(text: string) {
  return text
    .replace(/^(• [^:\n]+): متاح [\d٠-٩۰-۹][^\n]*$/gm, "$1")
    .replace(/(?:المتاح في الموسم|متاح في الموسم)\s*:\s*[\d٠-٩۰-۹]+(?:[.٫][\d٠-٩۰-۹]+)?\s*(?:م²|كرتون|مسجد)\.?\s*/g, "")
    .replace(/\s*\(يتجاوز الكمية المتاحة للاعتماد:[^\n)]*\)/g, " (تخضع الكمية المطلوبة للمراجعة)")
    .replace(/(كمية [^\n]+\n(?:حد اعتماد المسجد:[^\n]*\n)?)اكتب عددًا صحيحًا\. القيمة من 1 إلى 100000000\./g, `$1${mawasimQuantityPrompt}`)
    .replace(/نفدت الكمية المتاحة لخدمة ([^.\n]+)\./g, "خدمة $1 غير متاحة للتقديم حاليًا.");
}

export function hideMawasimProgramStock(text: string) {
  return hideMawasimStock(text).split("\n").filter(line => !/[\d٠-٩۰-۹]/.test(line)
    || !asksAboutMawasimStock(normalize(line), true)).join("\n");
}
