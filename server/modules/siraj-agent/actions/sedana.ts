import { DELIVERY_FREQUENCIES, getItemLimitForFrequency, type SedanaBasketItem } from "../../../../client/src/components/sedana/sedanaTypes";
import type { RexDraft, RexField, RexStep } from "../siraj-agent.contract";
import { ask, conditionsText, missingField, select, summary } from "./fields";
import type { RexApis } from "../siraj-agent.repository";

type SedanaMosque = Awaited<ReturnType<RexApis["mosques"]["getMyMosques"]>>["mosques"][number];
type SedanaProgram = Awaited<ReturnType<RexApis["programs"]["getActive"]>>[number];

const frequencyOptions = DELIVERY_FREQUENCIES.map(label => ({ value: label, label }));
const optionalNotes: RexField = { key: "sedana.notes", label: "تفاصيل احتياجات التشغيل", optional: true };

export async function sedanaBasket(api: RexApis, draft: RexDraft, mosque: SedanaMosque, program: SedanaProgram, inquiryId: number): Promise<RexStep> {
  const values = draft.values;
  const conditions = conditionsText(program.conditions);
  if (values.terms !== true) {
    return ask(select("terms", "الموافقة على شروط سدانة", [{ value: true, label: "أوافق على الشروط" }],
      [program.description, conditions, "هل توافق على تقديم الطلب ضمن ضوابط سدانة؟"].filter(Boolean).join("\n\n")));
  }
  const catalog = (await api.categories.getCategoryByType({ type: "sedana_items" }))?.values ?? [];
  const basketItems: SedanaBasketItem[] = [];
  for (let index = 0; index < 20; index++) {
    const prefix = `sedana.${index}.`;
    const choices = catalog.filter(item => !basketItems.some(selected => selected.dbCategoryId === item.id))
      .map(item => ({ value: item.id, label: item.nameAr || item.name }));
    const field = select(prefix + "item", "صنف سدانة", [
      ...choices, { value: "custom", label: "صنف غير موجود في الدليل" },
      ...(index ? [{ value: "done", label: "مراجعة سلة الأصناف" }] : []),
    ]);
    if (missingField([field], values)) return ask(field);
    const selected = values[field.key];
    if (selected === "done") break;
    const catalogItem = catalog.find(item => item.id === selected);
    const frequencyField = select(prefix + "frequency", "تكرار التوريد", frequencyOptions);
    const customFields: RexField[] = catalogItem ? [] : [
      { key: prefix + "name", label: "اسم الصنف المطلوب", min: 2, max: 150 },
      { key: prefix + "unit", label: "وحدة القياس", min: 1, max: 30 },
    ];
    const missingDetails = missingField([...customFields, frequencyField], values);
    if (missingDetails) return ask(missingDetails, [...customFields, frequencyField]);
    const frequency = DELIVERY_FREQUENCIES.find(value => value === values[frequencyField.key])!;
    const meta = catalogItem?.metadata;
    const item: SedanaBasketItem = {
      id: `rex-${index + 1}`, dbCategoryId: catalogItem?.id,
      category: meta?.category || "أدوات المسجد العامة",
      name: catalogItem ? catalogItem.nameAr || catalogItem.name : String(values[prefix + "name"]),
      unit: catalogItem ? meta?.unit || "وحدة" : String(values[prefix + "unit"]),
      isCustom: !catalogItem,
      monthlyLimit: meta?.monthlyLimit, quarterlyLimit: meta?.quarterlyLimit,
      semiAnnualLimit: meta?.semiAnnualLimit, oneTimeLimit: meta?.oneTimeLimit, periodLimits: meta?.periodLimits,
      quantity: 0, frequency,
    };
    const quantity: RexField = { key: prefix + "quantity", label: `كمية ${item.name} (${item.unit})`,
      kind: "number", integer: true, min: Math.max(1, Math.ceil(getItemLimitForFrequency(item) ?? 1)), max: 100_000 };
    if (missingField([quantity], values)) return ask(quantity);
    item.quantity = Number(values[quantity.key]);
    basketItems.push(item);
  }
  const description = String(values[optionalNotes.key] || "");
  return {
    kind: "review",
    fields: [optionalNotes],
    text: [`تقديم طلب سدانة لمسجد ${mosque.name} – ${mosque.city}`,
      ...basketItems.map(item => `${item.name} – ${item.quantity} ${item.unit} – ${item.frequency}`),
      summary([optionalNotes], values), conditions ? `الشروط التي وافقت عليها:\n${conditions}` : ""].filter(Boolean).join("\n"),
    execute: async () => {
      const result = await api.requests.create({
        programType: program.id, mosqueId: mosque.id, priority: "normal", description,
        programData: { basketItems, mosqueArea: mosque.area ?? undefined, actualWorshippers: mosque.capacity ?? undefined,
          contractDurationMonths: 12, workDescription: description || "طلب برنامج سدانة" },
      });
      const linked = await api.sedana.linkCompletedRequest({ inquiryId, requestId: result.requestId })
        .then(result => result.success).catch(() => false);
      return {
        text: `تم تقديم طلب سدانة رقم ${result.requestNumber}.` + (linked ? "" : " تعذّر تحديث رابط التأهيل. راجع تفاصيل طلبك."),
        target: { name: "requestDetails", id: result.requestId }, refresh: true,
      };
    },
  };
}
