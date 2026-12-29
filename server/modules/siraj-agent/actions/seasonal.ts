import {
  carpetArea, evaluateMawasimExceptionState, getSeasonalMosqueProfileUpdates, prayerMeasurementsSchema,
  SEASONAL_MAX_REQUEST_QUANTITY, SEASONAL_PLEDGE, SEASONAL_PRE_SUBMIT_NOTICE, SEASONAL_SUBMISSION_NOTICE,
  seasonalExtraServiceItemSchema, seasonalMosqueLimit, seasonalQuantitiesSchema, seasonalServiceIds, seasonalServices,
  type SeasonalExtraServiceItem, type SeasonalMosqueSnapshot, type SeasonalService,
} from "../../../../shared/mawasim";
import { booleanOptions, type RexDraft, type RexField, type RexStep } from "../siraj-agent.contract";
import { ask, missingField, select, summary } from "./fields";
import type { RexApis } from "../siraj-agent.repository";
import { namedChoice, normalize } from "../siraj-agent.validation";

type Portal = Awaited<ReturnType<RexApis["mawasim"]["portal"]>>;
const target = { name: "mawasim" } as const;
const reply = (text: string): RexStep => ({ kind: "reply", reply: { text, target } });
const profileFields: RexField[] = [
  { key: "city", label: "المدينة", max: 100 },
  { key: "district", label: "الحي", max: 100 },
  { key: "address", label: "العنوان", max: 500 },
  { key: "worshippers", label: "عدد المصلين", kind: "number", min: 1, max: 100_000, integer: true },
];

const quantityText = (service: SeasonalService, quantity: number) => {
  const { scale, unit } = seasonalServices[service];
  return `${quantity / scale} ${unit}`;
};
const capacityFor = (portal: Portal, service: SeasonalService) =>
  portal.capacity.find(row => row.service === service)?.available ?? 0;

function measurementFields(prefix: string, label: string, visibleWhen?: RexField["visibleWhen"]): RexField[] {
  return [
    { key: prefix + "Length", label: `طول ${label} بالمتر`, kind: "number", min: 0.01, max: 1000, visibleWhen },
    { key: prefix + "Width", label: `عرض ${label} بالمتر`, kind: "number", min: 0.01, max: 1000, visibleWhen },
  ];
}

function readMeasurements(
  fields: RexField[], values: RexDraft["values"], current: (number | null)[],
  previous?: { lengthCm: number; widthCm: number } | null,
) {
  const lengths = fields.map((field, index) => {
    const saved = current[index];
    const fallback = index === 0 ? previous?.lengthCm : previous?.widthCm;
    const cm = [saved, fallback].find((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 100_000);
    return values[field.key] ?? (cm === undefined ? undefined : cm / 100);
  });
  const missing = missingField(fields, {
    ...values,
    ...Object.fromEntries(fields.map((field, index) => [field.key, lengths[index]])),
  });
  if (missing) return { missing };
  return { measurements: prayerMeasurementsSchema.parse({
    lengthCm: Math.round(Number(lengths[0]) * 100), widthCm: Math.round(Number(lengths[1]) * 100),
  }) };
}

function seasonDetails(portal: Portal) {
  if (!portal.season) return "";
  const season = portal.season;
  const services = seasonalServiceIds.filter(service => season.settings.services[service].enabled);
  return [
    `${season.title} — ${portal.eligible.length ? `${portal.eligible.length} من مساجدك مؤهلة` : "لا يوجد مسجد مؤهل في حسابك"}`,
    ...(services.length ? services.map(service => `• ${seasonalServices[service].label}: متاح ${quantityText(service, capacityFor(portal, service))}`)
      : ["لا توجد خدمات مفعّلة ضمن الموسم."]),
  ].join("\n");
}

export async function mawasimRequest(api: RexApis, draft: RexDraft): Promise<RexStep> {
  const v = draft.values;
  let portal = await api.mawasim.portal(typeof v.season === "number" ? { seasonId: v.season } : undefined);
  if (draft.context && v.start === undefined) {
    const text = normalize(draft.context);
    if (/(?:متاح|الخدمات|عرض المواسم|اعرض المواسم|عرض مواسم|اعرض مواسم)/.test(text) && !/طلب/.test(text)) v.start = "catalog";
    else if (/(?:اتابع|متابعه|اعرض|عرض|طلباتي).*(?:مواسم|موسمي)|^طلبات مواسم/.test(text)) v.start = false;
    else if (/(?:قدم|تقديم|انش|ابي|ابغي|بدي|اريد|اقدم|اتقدم).*طلب.*مواسم|^طلب (?:برنامج )?مواسم/.test(text)) v.start = true;
  }
  if (v.start === undefined) return ask(select("start", "برنامج مواسم", [
    { value: true, label: "تقديم طلب مواسم" },
    { value: "catalog", label: "عرض المواسم المتاحة وخدماتها" },
    { value: false, label: "متابعة طلبات مواسم" },
  ], "وش تحتاج في برنامج مواسم؟"));

  if (v.start === false) {
    const statuses = { submitted: "قيد المراجعة", approved: "معتمد", scheduled: "مجدول", completed: "مكتمل", rejected: "معتذر عنه" };
    return reply(portal.allRequests.length
      ? portal.allRequests.slice(0, 8).map(row => `${row.seasonTitle} – ${row.mosqueName} – ${statuses[row.status]}`).join("\n")
      : "لا توجد طلبات مواسم في حسابك.");
  }
  const active = portal.seasons.filter(season => season.isOpen);
  if (!active.length) return reply("التسجيل في مواسم مغلق حاليًا.");
  const blocked = portal.activeRequest && evaluateMawasimExceptionState(portal.activeRequest, portal.latestException).isBlocked;
  if (v.start === "catalog") {
    const choices = await Promise.all(active.map(season => season.id === portal.season?.id ? portal : api.mawasim.portal({ seasonId: season.id })));
    return reply([...choices.map(seasonDetails), SEASONAL_PRE_SUBMIT_NOTICE, SEASONAL_PLEDGE,
      blocked ? "لديك طلب مواسم فعّال. تقدر تطلب استثناء مواسم للمراجعة." : ""].filter(Boolean).join("\n\n"));
  }
  if (blocked) return reply("لديك طلب مواسم فعّال. اكتب «استثناء مواسم» إذا كنت تريد طلب السماح بالتقديم.");
  if (v.season === undefined && draft.context) {
    const named = namedChoice(draft.context, active.map(season => ({ value: season.id, labels: [season.title] })));
    if (named !== undefined) {
      v.season = named;
      if (portal.season?.id !== named) portal = await api.mawasim.portal({ seasonId: named });
    }
  }
  if (active.length > 1 && !active.some(season => season.id === v.season)) {
    const options = await Promise.all(active.map(season => season.id === portal.season?.id ? portal : api.mawasim.portal({ seasonId: season.id })));
    const eligible = options.filter(item => item.season && item.eligible.length);
    if (!eligible.length) return reply("لا يوجد مسجد مؤهّل في حسابك للمواسم المفتوحة. راجع اعتماد المسجد وصلاحية التقديم.");
    return ask(select("season", "الموسم المطلوب", eligible.map(item => ({ value: item.season!.id, label: item.season!.title })),
      eligible.map(seasonDetails).join("\n\n")));
  }
  const season = portal.season;
  if (!season?.isOpen) return reply("التسجيل لهذا الموسم مغلق.");
  if (!portal.eligible.length) return reply("لا يوجد مسجد مؤهّل لهذا الموسم في حسابك. راجع اعتماد المسجد وصلاحية التقديم.");
  if (draft.context && v.mosque === undefined) {
    const id = namedChoice(draft.context, portal.eligible.map(row => ({ value: row.id, labels: [row.name] })));
    if (id !== undefined) v.mosque = id;
  }
  const mosque = portal.eligible.find(row => row.id === v.mosque);
  if (!mosque) return ask(select("mosque", "المسجد المطلوب لمواسم",
    portal.eligible.map(row => ({ value: row.id, label: `${row.name} – ${row.city}` })), seasonDetails(portal)));

  const prefill = {
    city: mosque.previous?.city || mosque.city,
    district: mosque.previous?.district || mosque.district,
    address: mosque.previous?.address || mosque.address,
    worshippers: mosque.previous?.worshippers || mosque.capacity,
  };
  const values = { ...Object.fromEntries(Object.entries(prefill).filter((entry): entry is [string, string | number] => entry[1] != null && entry[1] !== "")), ...v };
  const missingProfile = missingField(profileFields, values);
  if (missingProfile) return ask(missingProfile, profileFields);

  const available = seasonalServiceIds.filter(service => season.settings.services[service].enabled && capacityFor(portal, service) > 0);
  const flags = available.map(service => select(`use.${service}`, `هل تحتاج خدمة ${seasonalServices[service].label}؟`, booleanOptions,
    `المتاح في الموسم: ${quantityText(service, capacityFor(portal, service))}.`));
  const missingFlag = missingField(flags, v);
  if (missingFlag) return ask(missingFlag, flags);
  const selected = available.filter(service => v[`use.${service}`] === true);

  const extras: SeasonalExtraServiceItem[] = [];
  const enabledEdits: RexField[] = [...profileFields, ...flags];
  const disabled = seasonalServiceIds.filter(service => !season.settings.services[service].enabled);
  for (let index = 0; index < disabled.length; index++) {
    const categoryField = select(`extra.${index}.category`, "هل ترغب في طلب خدمة إضافية غير مفعّلة في الموسم؟", [
      ...disabled.filter(service => !extras.some(item => item.category === service)).map(value => ({ value, label: seasonalServices[value].label })),
      { value: "none", label: "متابعة دون طلب إضافي" },
    ]);
    if (missingField([categoryField], v)) return ask(categoryField);
    const category = disabled.find(service => service === v[categoryField.key]);
    if (!category) break;
    const { label, unit } = seasonalServices[category];
    const amount: RexField = { key: `extra.${index}.quantity`, label: `كمية ${label} (${unit})`, kind: "number", positive: true,
      max: seasonalExtraServiceItemSchema.shape.quantity.maxValue ?? undefined };
    if (category !== "maintenance" && missingField([amount], v)) return ask(amount);
    extras.push({ id: `rex-${index + 1}`, category, title: label, quantity: category === "maintenance" ? 1 : Number(v[amount.key]), unit, costHalalas: 0 });
  }
  if (!selected.length && !extras.length) return reply("لم تختر خدمة. بإمكانك بدء طلب مواسم جديد.");

  const requested: Partial<Record<SeasonalService, number>> = {};
  const snapshot: SeasonalMosqueSnapshot = { city: String(values.city), district: String(values.district), address: String(values.address),
    worshippers: Number(values.worshippers), men: null, women: null };
  if (selected.includes("carpet")) {
    const menFields = measurementFields("men", "مصلى الرجال");
    const includeWomen = select("includeWomen", "هل يشمل الغسيل مصلى النساء؟", booleanOptions);
    v.includeWomen ??= Boolean(mosque.hasPrayerHall || mosque.previous?.women);
    const womenFields = measurementFields("women", "مصلى النساء", { key: includeWomen.key, value: true });
    enabledEdits.push(...menFields, includeWomen, ...(v.includeWomen ? womenFields : []));
    const men = readMeasurements(menFields, v, [mosque.menLengthCm, mosque.menWidthCm], mosque.previous?.men);
    if (men.missing) return ask(men.missing, menFields);
    snapshot.men = men.measurements;
    if (v.includeWomen) {
      const women = readMeasurements(womenFields, v, [mosque.womenLengthCm, mosque.womenWidthCm], mosque.previous?.women);
      if (women.missing) return ask(women.missing, womenFields);
      snapshot.women = women.measurements;
    }
    requested.carpet = carpetArea(snapshot.men, snapshot.women);
  }

  for (const service of selected) {
    if (service === "carpet") continue;
    const { label, unit, scale } = seasonalServices[service];
    if (unit === "مسجد") {
      requested[service] = 1;
      continue;
    }
    const ceiling = seasonalMosqueLimit(service, season.settings, snapshot.worshippers);
    const helper = Number.isFinite(ceiling) ? `حد اعتماد المسجد: ${quantityText(service, ceiling)}.` : "";
    const amount: RexField = { key: "quantity." + service, label: `كمية ${label} (${unit})`, kind: "number",
      min: 1, max: SEASONAL_MAX_REQUEST_QUANTITY / scale, integer: true,
      question: `المتاح في الموسم: ${quantityText(service, capacityFor(portal, service))}. ${helper}`.trim() };
    if (missingField([amount], v)) return ask(amount);
    enabledEdits.push(amount);
    requested[service] = Number(v[amount.key]) * scale;
  }
  if (requested.carpet === 0 || !seasonalQuantitiesSchema.safeParse(requested).success) {
    const edit = measurementFields("men", "مصلى الرجال");
    return ask({ ...edit[0], question: "المساحة المحسوبة خارج نطاق الإدخال. راجع قياسات المصليات وأدخل طول مصلى الرجال الصحيح." }, edit);
  }
  const notes: RexField = { key: "specialRequest", label: "طلب خاص أو ملاحظات إضافية", optional: true, max: 2000 };
  if (v.pledge !== true) return ask(select("pledge", "التعهّد قبل التقديم", [{ value: true, label: "أتعهد بصحة البيانات" }],
    `${SEASONAL_PRE_SUBMIT_NOTICE}\n${SEASONAL_PLEDGE}`));
  const updates = getSeasonalMosqueProfileUpdates(mosque, snapshot, selected.includes("carpet"));
  const profileChanges = [
    ...profileFields.filter(field => Object.hasOwn(updates, field.key === "worshippers" ? "capacity" : field.key)).map(field => field.label),
    ...(updates.menLengthCm !== undefined || updates.menWidthCm !== undefined || updates.area !== undefined ? ["قياسات مصلى الرجال"] : []),
    ...(updates.hasPrayerHall || updates.womenLengthCm !== undefined || updates.womenWidthCm !== undefined ? ["قياسات مصلى النساء"] : []),
  ];
  const halls = [snapshot.men && `مصلى الرجال: ${snapshot.men.lengthCm / 100} × ${snapshot.men.widthCm / 100} متر`,
    snapshot.women && `مصلى النساء: ${snapshot.women.lengthCm / 100} × ${snapshot.women.widthCm / 100} متر`];
  const services = selected.map(service => {
    const amount = requested[service]!;
    const ceiling = seasonalMosqueLimit(service, season.settings, snapshot.worshippers);
    const limits = [amount > ceiling ? `حد اعتماد المسجد ${quantityText(service, ceiling)}` : "",
      amount > capacityFor(portal, service) ? `المتاح في الموسم ${quantityText(service, capacityFor(portal, service))}` : ""].filter(Boolean);
    return `${seasonalServices[service].label}: ${quantityText(service, amount)}${limits.length ? ` (يتجاوز الكمية المتاحة للاعتماد: ${limits.join("، ")})` : ""}`;
  });
  return {
    kind: "review", fields: [...enabledEdits, notes],
    text: [`طلب مواسم — ${season.title}`, `المسجد: ${mosque.name}`, summary(profileFields, values), ...halls, ...services,
      ...extras.map(item => `خدمة إضافية: ${item.title} — ${item.quantity} ${item.unit}`), summary([notes], v),
      profileChanges.length ? `بتأكيد الإرسال سيُحدّث النظام بيانات المسجد: ${profileChanges.join("، ")}.` : "",
      SEASONAL_PRE_SUBMIT_NOTICE, SEASONAL_PLEDGE].filter(Boolean).join("\n"),
    execute: async () => {
      const result = await api.mawasim.submit({
        seasonId: season.id, mosqueId: mosque.id, snapshot, requested, pledge: true,
        ...(extras.length ? { extraServices: extras } : {}),
        specialRequest: String(v.specialRequest || "") || undefined,
      });
      return { text: `تم إرسال طلب مواسم رقم ${result.id}.\n${SEASONAL_SUBMISSION_NOTICE}`, target, refresh: true };
    },
  };
}
