import type { TrpcContext } from "../../../_core/context";
import { namedChoice } from "../siraj-agent.validation";
import { imamRestriction } from "./request-eligibility";
import { DELIVERY_FREQUENCIES, getItemLimitForFrequency, type SedanaBasketItem } from "../../../../client/src/components/sedana/sedanaTypes";
import { yesNo, type RexDraft, type RexField, type RexStep } from "../siraj-agent.contract";
import { ask, conditionsText, missingField, select, summary } from "./fields";
import { myApprovedMosques, ownRequest, type RexApis } from "../siraj-agent.repository";

type SedanaMosque = Awaited<ReturnType<RexApis["mosques"]["getMyMosques"]>>["mosques"][number];
type SedanaProgram = Awaited<ReturnType<RexApis["programs"]["getActive"]>>[number];

const frequencyOptions = DELIVERY_FREQUENCIES.map(label => ({ value: label, label }));
const optionalNotes: RexField = { key: "sedana.notes", label: "تفاصيل احتياجات التشغيل", optional: true };

async function sedanaBasket(api: RexApis, draft: RexDraft, mosque: SedanaMosque, program: SedanaProgram): Promise<RexStep> {
  const values = draft.values;
  const conditions = conditionsText(program.conditions);
  if (values.terms !== true) {
    return ask(select("terms", "الموافقة على شروط سدانة", [{ value: true, label: "أوافق على الشروط" }],
      [program.description, conditions, "هل توافق على تقديم الطلب ضمن ضوابط سدانة؟"].filter(Boolean).join("\n\n")));
  }
  const catalog = (await api.categories.getCategoryByType({ type: "sedana_items" }))?.values ?? [];
  const basketItems: SedanaBasketItem[] = [];
  const basketFields: RexField[] = [];
  for (let index = 0; ; index++) {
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
    const minimum = getItemLimitForFrequency(item);
    const quantity: RexField = { key: prefix + "quantity", label: `كمية ${item.name} (${item.unit})`,
      kind: "number", positive: true, min: minimum, max: Number.MAX_SAFE_INTEGER,
      question: minimum ? `الحد الأدنى لهذا التكرار: ${minimum} ${item.unit}.` : "أدخل كمية أكبر من صفر." };
    if (missingField([quantity], values)) return ask(quantity);
    item.quantity = Number(values[quantity.key]);
    basketItems.push(item);
    basketFields.push(frequencyField, { ...quantity, visibleWhen: { key: frequencyField.key, value: frequency } });
  }
  const description = String(values[optionalNotes.key] || "");
  return {
    kind: "review",
    fields: [...basketFields, optionalNotes],
    text: [`تقديم طلب سدانة لمسجد ${mosque.name} – ${mosque.city}`,
      ...basketItems.map(item => `${item.name} – ${item.quantity} ${item.unit} – ${item.frequency}`),
      summary([optionalNotes], values), conditions ? `الشروط التي وافقت عليها:\n${conditions}` : ""].filter(Boolean).join("\n"),
    execute: async () => {
      const result = await api.requests.create({
        programType: program.id, mosqueId: mosque.id, priority: "normal", description,
        programData: { basketItems, mosqueArea: mosque.area ?? undefined, actualWorshippers: mosque.capacity ?? undefined,
          contractDurationMonths: 12, workDescription: description || "طلب برنامج سدانة" },
      });
      return {
        text: `تم تقديم طلب سدانة رقم ${result.requestNumber}.`,
        target: { name: "requestDetails", id: result.requestId }, refresh: true,
      };
    },
  };
}

const reply = (text: string, target?: import("../siraj-agent.contract").RexTarget): RexStep => ({ kind: "reply", reply: { text, target } });

export async function sedanaRequest(api: RexApis, user: NonNullable<TrpcContext["user"]>, draft: RexDraft, mosqueKey = "mosque"): Promise<RexStep> {
  const program = (await api.programs.getActive()).find(item => item.id === "sedana");
  if (!program) return reply("التقديم على سدانة غير مفعّل حاليًا.");
  const mosques = await myApprovedMosques(api);
  if (draft.context && draft.values[mosqueKey] === undefined) {
    const id = namedChoice(draft.context, mosques.map(row => ({ value: row.id, labels: [row.name] })));
    if (id !== undefined) draft.values[mosqueKey] = id;
  }
  const mosque = mosques.find(row => row.id === draft.values[mosqueKey]);
  if (!mosques.length) return reply("يحتاج تأهيل سدانة مسجدًا معتمدًا.", { name: "mosques" });
  if (!mosque) return ask(select(mosqueKey, "اختر المسجد لتأهيل سدانة", mosques.map(row => ({ value: row.id, label: `${row.name} – ${row.city}` }))));
  const inquiry = await api.sedana.getMyInquiryStatus({ mosqueId: mosque.id });
  const target = { name: "newRequest" as const, program: "sedana", mosqueId: mosque.id };
  if (inquiry?.status === "pending") return reply("استبيان تأهيل هذا المسجد قيد المراجعة.", target);
  if (inquiry?.status === "approved") {
    if (inquiry.completedRequestId) {
      const request = await ownRequest(user.id, inquiry.completedRequestId);
      return reply("سبق ربط تأهيل هذا المسجد بطلب سدانة. يمكنك متابعة الطلب من طلباتك.",
        request ? { name: "requestDetails", id: request.id } : { name: "requests" });
    }
    if (await imamRestriction(api, user)) return reply("لديك طلب سابق قيد المعالجة. يمكنك متابعته أو طلب استثناء.", { name: "requests" });
    return sedanaBasket(api, draft, mosque, program);
  }
  const v = draft.values;
  const fields: RexField[] = [
    { key: "needs", label: "الاحتياجات الخاصة بالمسجد", min: 5 },
    select("warehouse", "هل يتوفر مستودع نظافة؟", [...yesNo, { value: "partial", label: "جزئيًا" }]),
    ...(v.warehouse === "yes" || v.warehouse === "partial" ? [{ key: "warehouseDetails", label: "تفاصيل المستودع", optional: true }] : []),
    select("plan", "هل توجد خطة تشغيلية؟", yesNo),
    ...(v.plan === "yes" ? [{ key: "planDetails", label: "تفاصيل الخطة التشغيلية", optional: true }] : []),
    { key: "notes", label: "ملاحظات إضافية", optional: true },
  ];
  const missing = missingField(fields.filter(field => !field.optional), v);
  if (missing) return ask(missing, fields);
  return { kind: "review", fields, text: `إرسال تأهيل سدانة لمسجد ${mosque.name}\n${summary(fields, v)}`, execute: async () => {
    await api.sedana.submitInquiry({
      mosqueId: mosque.id, specificNeeds: String(v.needs),
      hasCleaningWarehouse: v.warehouse as "yes" | "no" | "partial",
      hasOperationalPlan: v.plan as "yes" | "no",
      warehouseDetails: String(v.warehouseDetails || "") || null,
      operationalPlanDetails: String(v.planDetails || "") || null,
      additionalNotes: String(v.notes || "") || null,
    });
    return { text: "تم إرسال استبيان التأهيل للمراجعة.", refresh: true, target };
  } };
}
