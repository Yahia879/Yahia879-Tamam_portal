import type { TrpcContext } from "../../_core/context";
import { MOSQUE_TYPES, readMosqueMapPoint } from "../../../shared/mosqueRegistration";
import { booleanOptions, isRexFieldVisible, type RexDraft, type RexField, type RexStep, type RexValue } from "./rex.contract";
import { ask, conditionsText, configField, missingField, select, summary } from "./rex.fields";
import { myApprovedMosques, sedanaAllowed, type RexApis } from "./rex.repository";
import { namedChoice, normalize, prefillValue } from "./rex.validation";
import { sedanaBasket } from "./rex.sedana";
import { mawasimRequest } from "./rex.seasonal";

export async function imamRestriction(api: RexApis, user: NonNullable<TrpcContext["user"]>) {
  if (user.requesterType !== "imam") return false;
  const [latest, exception] = await Promise.all([
    api.requests.getMyRequests({ limit: 1, page: 1 }),
    api.requests.getLatestException(),
  ]);
  const request = latest.requests[0];
  return Boolean(request && !["completed", "rejected"].includes(request.status)
    && !(exception?.status === "approved" && +new Date(exception.createdAt) > +new Date(request.createdAt)));
}

export async function serviceRequest(api: RexApis, user: NonNullable<TrpcContext["user"]>, draft: RexDraft): Promise<RexStep> {
  const values = draft.values;
  const wizard = draft.requestWizard;
  const [programs, mosques] = await Promise.all([api.programs.getActive(), myApprovedMosques(api)]);
  if (!programs.length) return { kind: "reply", reply: { text: "لا توجد برامج طلب خدمة متاحة حاليًا." } };
  const mosqueChoices = mosques.map(mosque => ({ value: mosque.id, label: `${mosque.name}${mosque.city ? ` – ${mosque.city}` : ""}` }));
  const named = draft.hint ? programs.find(program => [program.id, program.name].some(value => normalize(value) === normalize(draft.hint!))) : undefined;
  const requiresMosque = (item: typeof programs[number]) => item.requiresMosque ?? item.id !== "bunyan";
  if (draft.context) {
    const requestedProgram = namedChoice(draft.context, programs.map(row => ({ value: row.id, labels: [row.name] }))) || named?.id;
    const requestedMosque = namedChoice(draft.context, mosques.map(row => ({ value: row.id, labels: [row.name] })));
    if (requestedProgram && values.program === undefined) values.program = requestedProgram;
    if (requestedMosque && values.mosqueId === undefined) values.mosqueId = requestedMosque;
    const selected = programs.find(row => row.id === values.program);
    if (wizard && selected && (!requiresMosque(selected) || values.mosqueId)) wizard.step = "details";
    draft.context = undefined;
    draft.hint = undefined;
  }
  const program = programs.find(row => row.id === values.program) || named;
  const mosque = mosques.find(row => row.id === values.mosqueId);
  if (wizard && (wizard.step === "selection" || !program || (requiresMosque(program) && !mosque))) {
    const returning = wizard.step !== "selection";
    wizard.step = "selection";
    if (named && values.program === undefined) values.program = named.id;
    if (returning && !program) wizard.errors.program = "اختر خدمة من القائمة.";
    if (returning && program && requiresMosque(program) && !mosque) wizard.errors.mosqueId = "اختر مسجدًا معتمدًا لهذه الخدمة.";
    return {
      kind: "form", mode: "selection", text: mosque ? `المسجد المختار ${mosque.name}. اختر نوع الخدمة للمتابعة.`
        : program ? `الخدمة المختارة ${program.name}. اختر المسجد المطلوب إذا كانت الخدمة تتطلبه.`
        : "اختر نوع الخدمة والمسجد المطلوب إذا كانت الخدمة تتطلبه.",
      fields: [
        select("program", "نوع الخدمة", programs.map(row => ({ value: row.id, label: row.name }))),
        { ...select("mosqueId", "المسجد المطلوب", mosqueChoices), optional: true },
      ],
      requiredMosqueFor: programs.filter(requiresMosque).map(item => item.id),
      ...(!mosqueChoices.length ? { target: { name: "newMosque" as const } } : {}),
    };
  }
  if (!program && values.mosqueId === undefined && mosqueChoices.length) {
    return ask(select("mosqueId", "المسجد المطلوب", [...mosqueChoices, { value: 0, label: "برنامج لا يتطلب مسجدًا مسجّلًا" }]));
  }
  if (!program) return ask(select("program", "نوع الخدمة المطلوبة", programs.map(row => ({ value: row.id, label: row.name }))));
  const conditions = conditionsText(program.conditions);
  const terms = select("terms", `الشروط والأحكام لبرنامج ${program.name}`, [{ label: "أوافق على الشروط", value: true }],
    [program.description, conditions, conditions ? "هل توافق على هذه الشروط؟" : `هل توافق على تقديم الطلب ضمن ضوابط برنامج ${program.name}؟`].filter(Boolean).join("\n\n"));
  if (["mawasim", "mwasim"].includes(program.id)) {
    if (values.terms !== true) return ask(terms);
    values.start = true;
    if (values.mosque === undefined && values.mosqueId) values.mosque = values.mosqueId;
    const step = await mawasimRequest(api, draft);
    return step.kind === "review" && conditions
      ? { ...step, text: `${step.text}\nالشروط التي وافقت عليها:\n${conditions}` }
      : step;
  }
  if (program.id === "sedana" && !sedanaAllowed(user.phone)) {
    return { kind: "reply", reply: { text: "برنامج سدانة مفعّل في المنصة. التقديم عليه متاح للحسابات المؤهلة، وهذا الحساب غير مشمول حاليًا." } };
  }
  if (await imamRestriction(api, user)) {
    return { kind: "reply", reply: { text: "يوجد طلب سابق قيد المعالجة. يمكنك متابعته أو كتابة «اطلب استثناء» لطلب مراجعة السماح بالتقديم.", target: { name: "requests" } } };
  }
  const needsMosque = requiresMosque(program);
  if (needsMosque && !mosque) {
    if (!mosqueChoices.length) return { kind: "reply", reply: { text: "هذا البرنامج يحتاج مسجدًا معتمدًا من مساجدك. يمكنك إضافة مسجد ومتابعة اعتماده.", target: { name: "newMosque" } } };
    return ask(select("mosqueId", "المسجد المعتمد المطلوب", mosqueChoices));
  }
  if (program.id === "sedana" && mosque) {
    const inquiry = await api.sedana.getMyInquiryStatus({ mosqueId: mosque.id });
    if (inquiry?.status === "approved" && !inquiry.completedRequestId) return sedanaBasket(api, draft, mosque, program, inquiry.id);
    return { kind: "reply", reply: { text: inquiry?.completedRequestId
      ? "سبق ربط تأهيل هذا المسجد بطلب سدانة. تابع الطلب من قائمة طلباتك."
      : "اختيار الأصناف يتطلب تأهيل المسجد لسدانة. اكتب «تأهيل سدانة» لمتابعة التأهيل.",
    target: { name: "newRequest", program: program.id, mosqueId: mosque.id } } };
  }

  if (values.terms !== true) return ask(terms);

  const config = await api.forms.getServiceFormConfig({ serviceId: program.id });
  const rows = config.fields.filter(field => field.isActive && field.id !== "mosqueId").sort((a, b) => a.order - b.order);
  const fields: RexField[] = [];
  let volunteerDeclined = false;
  const programData: Record<string, unknown> = Object.create(null);
  if (needsMosque && mosque) {
    for (const key of ["city", "district", "address", "hasPrayerHall"] as const) {
      if (mosque[key] != null) programData[key] = mosque[key];
    }
    programData.mosqueName = mosque.name;
    if (mosque.area) programData.mosqueArea = String(mosque.area);
    if (mosque.capacity) programData.actualWorshippers = String(mosque.capacity);
  }
  const prayerHall = values["data.hasPrayerHall"] ?? programData.hasPrayerHall;
  if (prayerHall === true || prayerHall === "yes") {
    for (const [id, label] of [["womenPrayerArea", "مساحة مصلى النساء بالمتر المربع"], ["womenPrayerCapacity", "عدد المصليات في مصلى النساء"]]) {
      if (!config.fields.some(field => field.id === id)) rows.push({ id, label, type: "number", isActive: true, required: false, order: 100 });
    }
  }
  for (const field of rows) {
    if (/^(?:landOwnership|landArea|landProposal)$/.test(field.id) && values["data.hasLand"] !== "yes") continue;
    if (field.id === "donationAmount" && values["data.hasDonor"] !== "yes") continue;
    if (/^womenPrayer(?:Area|Capacity)$/.test(field.id)
      && prayerHall !== true && prayerHall !== "yes") continue;
    const question = configField(field, "data.");
    if (field.id === "willingToVolunteer") {
      question.optional = false;
      if (!question.choices?.length) question.choices = [{ label: "نعم", value: "yes" }, { label: "لا", value: "no" }];
      if (values[question.key] === "no" || values[question.key] === false) {
        question.question = [question.question, "إكمال هذا الطلب يتطلب الموافقة على التطوع والمتابعة."].filter(Boolean).join("\n");
        if (!wizard) return ask(question);
        volunteerDeclined = true;
      }
    }
    const existing = programData[field.id];
    if (typeof existing === "string" || typeof existing === "number" || typeof existing === "boolean") {
      const display = typeof existing === "boolean" ? (existing ? "نعم" : "لا") : existing;
      question.question = [question.question, `القيمة المسجّلة للمسجد: ${display}`].filter(Boolean).join("\n");
      if (wizard && values[question.key] === undefined) {
        const matching = question.choices?.find(option => option.value === existing);
        const prefill = question.kind === "number" ? Number(existing) : existing;
        if (matching || (!question.choices && !missingField([question], { [question.key]: prefill }))) {
          values[question.key] = prefill;
        }
      }
    }
    if (question.choices?.length === 0 && question.optional) continue;
    if (question.choices?.length === 0) {
      return { kind: "reply", reply: { text: `راجع خيارات «${field.label}» في نموذج الخدمة.`, target: { name: "newRequest", program: program.id, mosqueId: mosque?.id } } };
    }
    fields.push(question);
    const answer = values[question.key];
    if (answer !== undefined && answer !== "") programData[field.id] = answer;
  }
  if (wizard) {
    if (volunteerDeclined) wizard.errors["data.willingToVolunteer"] = "يلزم الموافقة للمتابعة.";
    if (wizard.step !== "review" || missingField(fields.filter(field => !field.optional), values) || Object.keys(wizard.errors).length) {
      wizard.step = "details";
      return { kind: "form", mode: "details", text: `البيانات الأساسية لطلب ${program.name}. أكمل الخانات الإلزامية ثم راجع الطلب قبل الإرسال.`, fields };
    }
  } else {
    const missing = missingField(fields, values);
    if (missing) return ask(missing);
  }
  const locationFields = [
    { key: "data.city", label: "المدينة" }, { key: "data.district", label: "الحي" },
    { key: "data.address", label: "العنوان" }, { key: "data.mosqueArea", label: "مساحة المسجد" },
    { key: "data.actualWorshippers", label: "عدد المصلين" }, { key: "data.hasPrayerHall", label: "مصلى النساء" },
  ].filter(field => !fields.some(item => item.key === field.key) && programData[field.key.slice(5)] !== undefined);
  const reviewFields = [...locationFields, ...fields];
  const reviewValues = Object.fromEntries(reviewFields.map(field => [field.key, programData[field.key.slice(5)] ?? ""])) as Record<string, RexValue>;
  const priority = values["data.urgencyLevel"];
  return {
    kind: "review",
    text: [`تقديم طلب ${program.name}`, needsMosque && mosque ? `المسجد: ${mosque.name} – ${mosque.city}` : "هذا البرنامج لا يتطلب مسجدًا مسجّلًا.",
      summary(reviewFields, reviewValues, true), conditions ? `الشروط التي وافقت عليها:\n${conditions}` : ""].filter(Boolean).join("\n"),
    execute: async () => {
      const result = await api.requests.create({
        programType: program.id, mosqueId: needsMosque ? mosque?.id : null, programData,
        description: typeof programData.workDescription === "string" ? programData.workDescription : undefined,
        descriptiveName: typeof programData.descriptiveName === "string" ? programData.descriptiveName : undefined,
        priority: priority === "urgent" || priority === "medium" ? priority : "normal",
      });
      let failed = 0;
      for (const field of fields.filter(item => item.kind === "file")) {
        const file = draft.attachments.get(field.key);
        if (!file) continue;
        try {
          await api.storage.uploadRequestAttachment({
            requestId: result.requestId, fileName: file.name,
            fileData: file.bytes.toString("base64"), mimeType: file.mimeType, category: "other",
          });
        } catch { failed++; }
      }
      return {
        text: `تم تقديم الطلب رقم ${result.requestNumber}.` + (failed ? ` تعذّر ربط ${failed} من المرفقات. راجع تفاصيل الطلب.` : ""),
        target: { name: "requestDetails", id: result.requestId }, refresh: true,
      };
    },
  };
}

export async function mosqueRegistration(api: RexApis, user: NonNullable<TrpcContext["user"]>, draft: RexDraft): Promise<RexStep> {
  const { stats } = await api.mosques.getMyMosques({ page: 1, limit: 1 });
  if (stats.pending >= 1 + (user.mosqueExemptions ?? 0)) {
    return { kind: "reply", reply: { text: "بلغت الحد المسموح للمساجد التي تنتظر الاعتماد. يمكنك متابعة حالة مساجدك من القائمة.", target: { name: "mosques" } } };
  }
  const wizard = draft.mosqueWizard;
  if (!wizard) {
    return { kind: "reply", reply: { text: "افتح نموذج «تسجيل مسجد جديد» وحدّد موقع المسجد على الخريطة.", target: { name: "newMosque" } } };
  }

  const values = draft.values;
  const category = await api.categories.getCategoryByType({ type: "city" });
  const cities = Array.from(new Set(category?.values?.filter(row => row.isActive !== false)
    .map(row => row.nameAr || row.name).filter(Boolean) ?? []));
  const cityField: RexField = {
    key: "city", label: "المدينة", section: "geography", min: 2, max: 100,
    ...(cities.length ? { choices: cities.map(city => ({ value: city, label: city })) } : {}),
  };
  const name: RexField = { key: "name", label: "اسم المسجد", section: "basic", min: 2, max: 255 };
  const dimension = (key: string, label: string, section: RexField["section"]): RexField =>
    ({ key, label, section, kind: "number", min: 0.01, max: 1000 });
  const womenSection = { section: "additional" as const, visibleWhen: { key: "hasPrayerHall", value: true } };
  const fields: RexField[] = [
    name,
    { ...select("mosqueType", "نوع المسجد", [...MOSQUE_TYPES]), section: "basic" },
    { key: "capacity", label: "السعة التقديرية (عدد المصلين)", section: "basic", kind: "number", min: 1, max: 2_147_483_647, integer: true },
    dimension("menLength", "طول المسجد بالمتر", "basic"),
    dimension("menWidth", "عرض المسجد بالمتر", "basic"),
    { key: "mosqueAge", label: "عمر المسجد بالسنوات", section: "basic", kind: "number", min: 1, max: 2_147_483_647, integer: true, optional: true },
    cityField,
    { key: "district", label: "الحي", section: "geography", max: 100, optional: true },
    { key: "governorate", label: "المحافظة / المنطقة", section: "geography", max: 100, optional: true },
    { key: "center", label: "المركز", section: "geography", max: 100, optional: true },
    { key: "address", label: "العنوان أو الوصف المباشر", section: "geography", max: 900, optional: true },
    { key: "location", label: "موقع المسجد على الخريطة", section: "geography", kind: "location" },
    { ...select("hasPrayerHall", "هل يوجد مصلى للنساء؟", booleanOptions), section: "additional", optional: true },
    { ...dimension("womenLength", "طول مصلى النساء بالمتر", "additional"), ...womenSection },
    { ...dimension("womenWidth", "عرض مصلى النساء بالمتر", "additional"), ...womenSection },
    { key: "womenCapacity", label: "سعة مصلى النساء", kind: "number", min: 1, max: 2_147_483_647, integer: true, optional: true, ...womenSection },
    { key: "womenNotes", label: "ملاحظات مصلى النساء", multiline: true, optional: true, ...womenSection },
    { key: "notes", label: "ملاحظات أو مواصفات خاصة للمسجد", section: "additional", multiline: true, optional: true },
  ];

  if (draft.context) {
    for (const line of draft.context.split("\n")) {
      const explicit = /(?:^|\s)(?:اسم المسجد|اسمه|باسم)\s*[:：]?\s+(.+?)(?=\s+(?:في|بمدينة)\s|[،,.؟]|$)/.exec(line)?.[1];
      const mosque = /(?:^|\s)((?:مسجد|جامع|مصلى)\s+[^،,.؟]+?)(?=\s+(?:في|بمدينة)\s|[،,.؟]|$)/.exec(line)?.[1];
      const candidate = explicit ?? mosque;
      if (candidate && !/^(?:مسجد|جامع|مصلي) (?:جديد|الان|من |علي |في |لدي)/.test(normalize(candidate))) prefillValue(values, name, candidate);
      const city = /(?:اسم المدينة|المدينة|في مدينة|بمدينة|في)\s*[:：]?\s+([^،,.؟]+?)(?:[،,.؟]|$)/.exec(line)?.[1];
      if (city && !/^(?:التطبيق|البوابه|المنصه|مناره)$/.test(normalize(city))) {
        const listed = cities.find(option => normalize(option) === normalize(city));
        if (listed || !cities.length) prefillValue(values, cityField, listed ?? city);
      }
    }
    draft.context = undefined;
  }

  const activeFields = fields.filter(field => isRexFieldVisible(field, values));
  const location = readMosqueMapPoint(values.location);
  if (values.location && !location) wizard.errors.location = "حدّد نقطة صالحة على الخريطة.";
  if (cities.length && values.city && !cities.includes(String(values.city))) {
    delete values.city;
    wizard.errors.city = "اختر المدينة من دليل المنصة.";
  }
  const missing = missingField(activeFields.filter(field => !field.optional), values);
  if (wizard.step !== "review" || missing || !location || Object.keys(wizard.errors).length) {
    wizard.step = "details";
    return {
      kind: "form", mode: "mosque", fields,
      text: "أكمل الحقول الإلزامية في نموذج تسجيل المسجد وحدّد موقعه على الخريطة. الحقول الاختيارية متاحة عند الحاجة.",
    };
  }

  const hasPrayerHall = values.hasPrayerHall === true;
  const menLengthCm = Math.round(Number(values.menLength) * 100);
  const menWidthCm = Math.round(Number(values.menWidth) * 100);
  const area = Number((Number(values.menLength) * Number(values.menWidth)).toFixed(2));
  const womenArea = hasPrayerHall ? Number((Number(values.womenLength) * Number(values.womenWidth)).toFixed(2)) : undefined;
  const description = String(values.notes || "");
  const notes = hasPrayerHall ? [
    description,
    "[معلومات مصلى النساء]:",
    `- السعة: ${values.womenCapacity ? `${values.womenCapacity} مصلية` : "غير محدد"}`,
    `- المساحة: ${womenArea} م²`,
    `- ملاحظات: ${values.womenNotes || "لا يوجد"}`,
  ].filter(Boolean).join("\n") : description;
  const data = {
    name: String(values.name), mosqueType: String(values.mosqueType), city: String(values.city),
    latitude: location.lat, longitude: location.lng, area, menLengthCm, menWidthCm, capacity: Number(values.capacity),
    district: String(values.district || "") || undefined, governorate: String(values.governorate || "") || undefined,
    center: String(values.center || "") || undefined, address: String(values.address || "") || undefined,
    mosqueAge: typeof values.mosqueAge === "number" ? values.mosqueAge : undefined,
    hasPrayerHall, notes: notes || undefined,
    womenLengthCm: hasPrayerHall ? Math.round(Number(values.womenLength) * 100) : undefined,
    womenWidthCm: hasPrayerHall ? Math.round(Number(values.womenWidth) * 100) : undefined,
  };
  return {
    kind: "review",
    text: [
      "إرسال تسجيل المسجد للمراجعة",
      summary(activeFields.filter(field => field.kind !== "location"), { ...values, hasPrayerHall }),
      `الموقع المحدد بالخريطة: ${location.lat.toFixed(8)}، ${location.lng.toFixed(8)}`,
      `مساحة المسجد: ${area} م²`,
      womenArea !== undefined ? `مساحة مصلى النساء: ${womenArea} م²` : "",
    ].filter(Boolean).join("\n"),
    execute: async () => {
      const result = await api.mosques.create(data);
      return { text: "تم تسجيل المسجد وإرساله للاعتماد.", target: { name: "mosqueDetails", id: result.mosqueId }, refresh: true };
    },
  };
}
