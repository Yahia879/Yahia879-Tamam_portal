import {
  carpetArea, evaluateMawasimExceptionState, seasonalMosqueLimit, seasonalServiceIds, seasonalServices,
  type SeasonalService, type SeasonalExtraServiceItem,
} from "../../../../shared/mawasim";
import { booleanOptions, type RexDraft, type RexField, type RexStep } from "../siraj-agent.contract";
import { ask, missingField, select, summary } from "./fields";
import type { RexApis } from "../siraj-agent.repository";
import { namedChoice, normalize } from "../siraj-agent.validation";

const dimensions = (prefix: string, label: string): RexField[] => [
  { key: prefix + "Length", label: `طول ${label} بالمتر`, kind: "number", min: 0.01, max: 1000 },
  { key: prefix + "Width", label: `عرض ${label} بالمتر`, kind: "number", min: 0.01, max: 1000 },
];

export async function mawasimRequest(api: RexApis, draft: RexDraft): Promise<RexStep> {
  const v = draft.values;
  const target = { name: "mawasim" } as const;
  const stop = (text: string): RexStep => ({ kind: "reply", reply: { text, target } });
  const portal = await api.mawasim.portal(typeof v.season === "number" ? { seasonId: v.season } : undefined);
  if (draft.context && v.start === undefined) {
    const context = normalize(draft.context);
    if (/(?:اتابع|متابعه|اعرض|عرض|طلباتي).*(?:مواسم|موسمي)/.test(context)) v.start = false;
    else if (/(?:قدم|تقديم|انش|ابي|بدي|اريد|اقدم|اتقدم).*طلب.*مواسم/.test(context)) v.start = true;
  }
  if (v.start === undefined) return ask(select("start", "برنامج مواسم", [
    { value: true, label: "تقديم طلب مواسم" }, { value: false, label: "عرض طلبات مواسم" },
  ], "هل تريد تقديم طلب مواسم أو متابعة طلباتك؟"));
  if (v.start === false) {
    return stop(portal.allRequests.length
      ? portal.allRequests.slice(0, 8).map(row => `${row.seasonTitle} – ${row.mosqueName} – ${{ submitted: "قيد المراجعة", approved: "معتمد", scheduled: "مجدول", completed: "مكتمل", rejected: "معتذر عنه" }[row.status]}`).join("\n")
      : "لا توجد طلبات مواسم في حسابك.");
  }
  const active = portal.seasons.filter(season => season.isOpen);
  if (!active.length) return stop("التسجيل في مواسم مغلق حاليًا.");
  if (portal.activeRequest && evaluateMawasimExceptionState(portal.activeRequest, portal.latestException).isBlocked) {
    return stop("لديك طلب مواسم فعال. اكتب «استثناء مواسم» إذا كنت تريد طلب السماح بالتقديم.");
  }
  if (active.length > 1 && !active.some(season => season.id === v.season)) {
    return ask(select("season", "الموسم المطلوب", active.map(season => ({ value: season.id, label: season.title }))));
  }
  const season = portal.season;
  if (!season?.isOpen || !portal.eligible.length) return stop("لا يظهر مسجد مؤهّل للتقديم في هذا الموسم.");
  if (draft.context && v.mosque === undefined) {
    const mosqueId = namedChoice(draft.context, portal.eligible.map(row => ({ value: row.id, labels: [row.name] })));
    if (mosqueId !== undefined) v.mosque = mosqueId;
    draft.context = undefined;
  }
  const mosque = portal.eligible.find(row => row.id === v.mosque);
  if (!mosque) return ask(select("mosque", "المسجد المطلوب لمواسم", portal.eligible.map(row => ({ value: row.id, label: `${row.name} – ${row.city}` }))));

  const prefill = {
    city: mosque.previous?.city || mosque.city,
    district: mosque.previous?.district || mosque.district,
    address: mosque.previous?.address || mosque.address,
    worshippers: mosque.previous?.worshippers || mosque.capacity,
  };
  const profileFields: RexField[] = [
    { key: "city", label: "المدينة", max: 100 },
    { key: "district", label: "الحي", max: 100 },
    { key: "address", label: "العنوان", max: 500 },
    { key: "worshippers", label: "عدد المصلين", kind: "number", min: 1, max: 100_000, integer: true },
  ];
  const values = { ...Object.fromEntries(Object.entries(prefill).filter((entry): entry is [string, string | number] => entry[1] != null && entry[1] !== "")), ...v };
  const missingProfile = missingField(profileFields, values);
  if (missingProfile) return ask(missingProfile, profileFields);
  const available = seasonalServiceIds.filter(service => season.settings.services[service].enabled
    && (portal.capacity.find(row => row.service === service)?.available ?? 0) > 0);
  const flags = available.map(service => select(`use.${service}`, `هل تحتاج خدمة ${seasonalServices[service].label}؟`, booleanOptions));
  const missingFlag = missingField(flags, v);
  if (missingFlag) return ask(missingFlag, flags);
  const selected = available.filter(service => v[`use.${service}`] === true);
  const extras: SeasonalExtraServiceItem[] = [];
  const disabledServices = seasonalServiceIds.filter(service => !season.settings.services[service].enabled);
  for (let index = 0; index < disabledServices.length; index++) {
    const categoryField = select(`extra.${index}.category`, "هل تريد إضافة خدمة غير مفعّلة ضمن الموسم؟", [
      ...disabledServices.filter(service => !extras.some(item => item.category === service))
        .map(value => ({ value, label: seasonalServices[value].label })),
      { value: "none", label: "متابعة دون إضافة خدمة" },
    ]);
    if (missingField([categoryField], v)) return ask(categoryField);
    const category = disabledServices.find(service => service === v[categoryField.key]);
    if (!category) break;
    const { label, unit } = seasonalServices[category];
    const amount: RexField = { key: `extra.${index}.quantity`, label: `كمية ${label} (${unit})`, kind: "number", min: 0.01, max: 100_000 };
    if (unit !== "مسجد" && missingField([amount], v)) return ask(amount);
    extras.push({ id: `rex-${index + 1}`, category, title: label, quantity: unit === "مسجد" ? 1 : Number(v[amount.key]), unit, costHalalas: 0 });
  }
  if (!selected.length && !extras.length) return stop("لم تختر خدمة. بإمكانك بدء طلب مواسم جديد.");
  const requested: Partial<Record<SeasonalService, number>> = {};
  const needCarpet = selected.includes("carpet");
  const existingMen = mosque.previous?.men ?? (mosque.menLengthCm && mosque.menWidthCm
    ? { lengthCm: mosque.menLengthCm, widthCm: mosque.menWidthCm } : null);
  const existingWomen = mosque.previous?.women ?? (mosque.womenLengthCm && mosque.womenWidthCm
    ? { lengthCm: mosque.womenLengthCm, widthCm: mosque.womenWidthCm } : null);
  const measurementFields: RexField[] = [];
  let men = needCarpet ? existingMen : null;
  let women = needCarpet ? existingWomen : null;
  if (needCarpet && !men) {
    measurementFields.push(...dimensions("men", "مصلى الرجال"));
    const missing = missingField(measurementFields, v);
    if (missing) return ask(missing, measurementFields);
    men = { lengthCm: Math.round(Number(v.menLength) * 100), widthCm: Math.round(Number(v.menWidth) * 100) };
  }
  if (needCarpet && !women && mosque.hasPrayerHall) {
    const fields = dimensions("women", "مصلى النساء");
    measurementFields.push(...fields);
    const missing = missingField(fields, v);
    if (missing) return ask(missing, fields);
    women = { lengthCm: Math.round(Number(v.womenLength) * 100), widthCm: Math.round(Number(v.womenWidth) * 100) };
  }
  for (const service of selected) {
    const { label, unit, scale } = seasonalServices[service];
    const max = Math.min(portal.capacity.find(row => row.service === service)!.available,
      seasonalMosqueLimit(service, season.settings, Number(values.worshippers)));
    if (service === "carpet" && men) {
      const amount = carpetArea(men, women);
      if (amount > max || amount < 1) return stop("مساحة غسيل الفرش المحسوبة خارج الحد المتاح. راجع القياسات في نموذج مواسم.");
      requested.carpet = amount;
    } else if (unit === "مسجد") {
      if (max < 1) return stop(`لم تعد خدمة ${label} متاحة.`);
      requested[service] = 1;
    } else {
      const amount: RexField = { key: "quantity." + service, label: `كمية ${label} (${unit})`, kind: "number", min: 1, max: max / scale, integer: true };
      if (missingField([amount], v)) return ask(amount);
      requested[service] = Number(v[amount.key]) * scale;
    }
  }
  const notes: RexField = { key: "specialRequest", label: "طلب خاص أو ملاحظات إضافية", optional: true };
  if (v.pledge !== true) return ask(select("pledge", "التعهّد بصحة البيانات", [{ value: true, label: "أتعهد بصحة البيانات" }]));
  const snapshot = { city: String(values.city), district: String(values.district), address: String(values.address),
    worshippers: Number(values.worshippers), men, women };
  const services = selected.map(key => `${seasonalServices[key].label}: ${Number(requested[key]) / seasonalServices[key].scale} ${seasonalServices[key].unit}`);
  return {
    kind: "review",
    fields: [...profileFields, ...measurementFields, notes],
    text: [`طلب مواسم — ${season.title}`, `المسجد: ${mosque.name}`,
      summary(profileFields, values), summary(measurementFields, v), ...services,
      ...extras.map(item => `خدمة إضافية: ${item.title} – ${item.quantity} ${item.unit}`), summary([notes], v), "تم التعهّد بصحة البيانات."]
      .filter(Boolean).join("\n"),
    execute: async () => {
      const { id } = await api.mawasim.submit({
        seasonId: season.id, mosqueId: mosque.id, snapshot, requested, pledge: true,
        ...(extras.length ? { extraServices: extras } : {}),
        specialRequest: String(v.specialRequest || "") || undefined,
      });
      return { text: `تم إرسال طلب مواسم رقم ${id}.`, target, refresh: true };
    },
  };
}
