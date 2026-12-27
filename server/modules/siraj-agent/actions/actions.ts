import type { TrpcContext } from "../../../_core/context";
import { storeAttachment } from "./attachments";
import { sirajIdentity, unsupportedReply, yesNo, type Intent, type RexDraft, type RexField, type RexStep } from "../siraj-agent.contract";
import { imamRestriction, mosqueRegistration, serviceRequest } from "./creation";
import { ask, conditionsText, configField, missingField, select, summary } from "./fields";
import { myApprovedMosques, ownRequest, sedanaAllowed, statusLabel, type RexApis } from "../siraj-agent.repository";
import { digits, namedChoice, normalize, prefillValue, stripAgentAddress } from "../siraj-agent.validation";
import { mawasimRequest } from "./seasonal";
import { sedanaBasket } from "./sedana";

const commands: [RegExp, Intent][] = [
  [/^(?:[صغت]ير |تغيير |غير |عدل )?(?:كلمه المرور|الباسورد|التوقيع|الايبان)/, "password"],
  [/^(?:اضف|اضيف|اضافه|سجل|تسجيل) (?:لي )?(?:مسجدا?|جامعا?|مصلي)(?: جديدا?)?(?: |$)/, "newMosque"],
  [/^(?:اضف|ارسل|اكتب) (?:لي )?تعليق(?:ا)? (?:علي )?(?:الطلب|طلب)(?: |$)/, "requestComment"],
  [/^(?:انشئ|انشي|انشا|قدم|انشاء|تقديم|تقدم|تنشئ|تنشي|افتح|ابغي|ابي|بدي|سوي) (?:لي )?طلب(?:ا)?(?: خدمه)?(?: جديد(?:ا)?)?(?: |$)/, "newRequest"],
  [/^(?:طلب خدمه|طلب جديد|new request)$/, "newRequest"],
  [/^(?:مساجدي|عرض المساجد|عرض مساجدي|حاله المسجد|my mosques)$/, "mosques"],
  [/^(?:طلباتي|متابعه طلب|تابع (?:لي )?طلب(?:ي)?|تتبع (?:لي )?طلب|اعرض (?:لي )?طلباتي|عرض طلباتي|حاله الطلب|my requests)(?: |$)/, "requests"],
  [/^(?:البرامج|الخدمات|برامج مناره|شروط البرامج|ما هي الخدمات)$/, "programs"],
  [/^(?:كل الاشعارات مقروءه|اقرا كل الاشعارات|اجعل الكل مقروء|تحديد الكل كمقروء)$/, "readNotifications"],
  [/^(?:اقرا اشعار|تحديد اشعار كمقروء)$/, "readNotification"],
  [/^(?:الاشعارات|اشعاراتي|عرض الاشعارات)$/, "notifications"],
  [/^(?:تقييم الطلب|قيم (?:الطلب|طلب)|ارسال تقييم)(?: |$)/, "evaluation"],
  [/^(?:تقييماتي|التقييمات الميدانيه)$/, "evaluations"],
  [/^(?:الملف الشخصي|حسابي|عرض حسابي)$/, "profile"],
  [/^(?:تعديل الملف الشخصي|حدث ملفي|(?:غير|عدل|حدث) (?:اسمي|جوالي|مدينتي|الاسم|رقم الجوال|المدينه))(?: |$)/, "editProfile"],
  [/^(?:اطلب استثناء|تقديم استثناء|طلب استثناء)$/, "exception"],
  [/^(?:استثناء مواسم|اطلب استثناء مواسم|طلب استثناء مواسم)$/, "mawasimException"],
  [/^(?:مواسم|طلب مواسم|قدم طلب مواسم|انشئ طلب مواسم)$/, "mawasim"],
  [/^(?:سدانه|تاهيل سدانه|استبيان سدانه|طلب سدانه)$/, "sedana"],
  [/^(?:الشحنات|شحناتي|طلبات الاستلام)$/, "shipments"],
  [/^(?:اكد الاستلام|تاكيد استلام|تاكيد الاستلام)$/, "receive"],
  [/^(?:ارفض الاستلام|رفض استلام|رفض الاستلام)$/, "rejectReceipt"],
  [/^(?:الدعم|الدعم الفني|تذاكر الدعم)$/, "support"],
  [/^(?:(?:افتح|انشئ|ارسل) (?:لي )?تذكره(?: دعم(?: فني)?)?|ارسل اقتراح|تذكره جديده)(?: |$)/, "newTicket"],
  [/^(?:(?:رد|الرد|ارسل رد) علي (?:تذكره|التذكره)(?: الدعم)?)(?: |$)/, "replyTicket"],
  [/^(?:مرحبا|اهلا|السلام عليكم|مساعده|ماذا تستطيع|help)$/, "help"],
];

function requestHint(text: string) {
  return text.match(/(?:[A-Za-z]+[\d-]*-)?[\d٠-٩۰-۹]+[A-Za-z\d-]*/)?.[0];
}

export const isIdentityQuestion = (raw: string) => /^(?:(?:(?:من|مين) (?:انت|تكون)|انت مين|معك مين|مع مين احكي|مع من اتحدث|(?:شو|وش|ايش|شنو|ما|ماذا) (?:هو )?(?:اسمك|هويتك|اسم الوكيل)|اسمك ايه|كيف اناديك|عرفني (?:عن|علي) نفسك|عرف(?:ني)? بنفسك)(?: |$)|(?:هل انت (?:الوكيل )?سراج|اسمك|هويتك|who are you|what is your name)$)/.test(stripAgentAddress(normalize(raw)));

export function contextHint(intent: Intent, text: string) {
  const hint = ["requests", "evaluation", "requestComment", "replyTicket"].includes(intent) ? requestHint(text) : undefined;
  return hint && digits(hint);
}

function hintedRequest(draft: RexDraft, requests: { id: number; requestNumber: string }[]) {
  return draft.hint && requests.find(row => row.requestNumber.toLowerCase() === draft.hint!.toLowerCase() || String(row.id) === draft.hint);
}

export function recognizeLocalAction(raw: string): { intent: Intent; hint?: string } | undefined {
  if (isIdentityQuestion(raw)) return { intent: "identity" };
  const text = stripAgentAddress(normalize(raw)).replace(/^(?:(?:نعم|ايه) )?(?:تقدر |بتقدر |فيني اطلب منك )?/, "");
  // Credentials belong in the profile form and are never sent to the model.
  if (/كلمه (?:المرور|السر)|باسورد|رمز التحقق|رقم الهويه|ايبان|password|otp|iban/.test(text)) return { intent: "password" };
  if (/^(?:(?:ابي|بدي|قدم|انشئ) (?:لي )?)?طلب (?:برنامج )?مواسم(?: |$)/.test(text)) return { intent: "mawasim" };
  const local = commands.find(([pattern]) => pattern.test(text))?.[1];
  if (local) {
    const program = /^.+? طلب(?: خدمه)?(?: جديد)?(?: (?:برنامج|لبرنامج))? (.+)$/.exec(text)?.[1];
    return { intent: local, hint: local === "newRequest" ? program : contextHint(local, raw) };
  }
}

const reply = (text: string, target?: import("../siraj-agent.contract").RexTarget): RexStep => ({ kind: "reply", reply: { text, target } });
const list = (items: string[], empty: string) => items.length ? items.map(item => `• ${item}`).join("\n") : empty;
const showsChange = (text: string) => ({ text, refresh: true });

function review(text: string, execute: Extract<RexStep, { kind: "review" }>["execute"]): RexStep {
  return { kind: "review", text, execute };
}

async function evaluation(api: RexApis, userId: number, draft: RexDraft): Promise<RexStep> {
  const values = draft.values;
  if (!values.request) {
    const { requests } = await api.requests.getMyRequests({ page: 1, limit: 100 });
    const eligible = requests.filter(row => ["handover", "closed"].includes(row.currentStage) || row.status === "completed")
      .filter(row => !row.isEvaluated);
    if (!eligible.length) return reply("لا تظهر طلبات مؤهلة للتقييم في قائمة طلباتك.", { name: "requests" });
    const selected = hintedRequest(draft, eligible);
    if (selected) values.request = selected.id;
    else return ask(select("request", "أي طلب تريد تقييمه؟", eligible.map(row => ({
      value: row.id, label: `${row.requestNumber}${row.mosqueName ? ` – ${row.mosqueName}` : ""}`,
    }))));
  }
  const request = await ownRequest(userId, Number(values.request));
  if (!request || request.isEvaluated || (!["handover", "closed"].includes(request.currentStage) && request.status !== "completed")) {
    return reply("الطلب غير متاح للتقييم في حسابك.", { name: "requests" });
  }
  const config = await api.forms.getEvaluationFormConfig();
  const configured = config.fields.filter(field => field.isActive).sort((a, b) => a.order - b.order);
  if (!configured.length) return reply("نموذج التقييم لهذا الطلب غير متاح حاليًا.", { name: "requestEvaluation", id: request.id });
  const dataFields = configured;
  const fields = dataFields.map(field => configField(field, "eval."));
  if (fields.some(field => !field.optional && field.choices?.length === 0)) {
    return reply("يرجى مراجعة خيارات التقييم في نموذج الطلب.", { name: "requestEvaluation", id: request.id });
  }
  const missing = missingField(fields.filter(field => !field.optional), values);
  if (missing) return ask(missing, fields);
  const answers: Record<string, unknown> = Object.fromEntries(dataFields.flatMap(field => {
    const answer = values["eval." + field.id];
    return answer === undefined || answer === "" ? [] : [[field.id, answer]];
  }));
  return review(`إرسال تقييم الطلب ${request.requestNumber}\n${summary(fields, values)}`, async () => {
    for (const field of fields.filter(item => item.kind === "file")) {
      const attachment = await storeAttachment(draft, field.key);
      if (attachment) answers[field.key.slice("eval.".length)] = attachment.url;
    }
    const result = await api.requests.submitBeneficiaryEvaluation({ requestId: request.id, answers });
    return { ...showsChange(result.message), target: { name: "requestDetails", id: request.id } };
  });
}

async function requestComment(api: RexApis, userId: number, draft: RexDraft): Promise<RexStep> {
  if (!draft.values.request) {
    const { requests } = await api.requests.getMyRequests({ page: 1, limit: 100, ...(draft.hint ? { search: draft.hint } : {}) });
    if (!requests.length) return reply("لا يظهر طلب مطابق في حسابك.", { name: "requests" });
    const selected = hintedRequest(draft, requests);
    if (selected) draft.values.request = selected.id;
    else return ask(select("request", "أي طلب تريد التعليق عليه؟", requests.map(row => ({ value: row.id, label: row.requestNumber }))));
  }
  const request = await ownRequest(userId, Number(draft.values.request));
  if (!request) return reply("الطلب غير متاح في حسابك.", { name: "requests" });
  const comment = { key: "comment", label: "نص التعليق على الطلب" };
  const commentText = draft.context && /(?:نص التعليق|التعليق)\s*[:：]\s*(.+)$/m.exec(draft.context)?.[1];
  prefillValue(draft.values, comment, commentText);
  draft.context = undefined;
  if (!draft.values.comment) return ask(comment);
  return review(`إضافة تعليق على الطلب ${request.requestNumber}\n${summary([comment], draft.values)}`, async () => {
    await api.requests.addComment({ requestId: request.id, comment: String(draft.values.comment), isInternal: false });
    return { ...showsChange("تمت إضافة التعليق."), target: { name: "requestDetails", id: request.id } };
  });
}

async function supportAction(api: RexApis, draft: RexDraft): Promise<RexStep> {
  const tickets = await api.support.getMyTickets();
  const target = { name: "support" } as const;
  const statuses: Record<string, string> = { pending: "قيد الانتظار", in_progress: "قيد المعالجة", resolved: "تم الحل", closed: "مغلقة" };
  if (draft.intent === "support") {
    return reply(list(tickets.slice(0, 8).map(ticket => `تذكرة #${ticket.id} – ${statuses[ticket.status] ?? ticket.status}`), "لا توجد تذاكر دعم في حسابك. يمكنك قول «افتح تذكرة دعم»."), target);
  }
  const fields: RexField[] = [];
  const replying = draft.intent === "replyTicket";
  let ticketId: number | undefined;
  if (replying) {
    if (!tickets.length) return reply("لا توجد تذاكر دعم في حسابك.", target);
    const ticket = tickets.find(row => row.id === draft.values.ticket || (!draft.values.ticket && String(row.id) === draft.hint));
    if (!ticket) return ask(select("ticket", "ما التذكرة التي تريد الرد عليها؟", tickets.map(row => ({ value: row.id, label: `تذكرة #${row.id}` }))));
    ticketId = ticket.id;
    draft.values.ticket = ticketId;
  } else {
    fields.push(select("ticketType", "نوع التذكرة", [{ value: "technical_issue", label: "مشكلة تقنية" }, { value: "suggestion", label: "اقتراح" }]));
  }
  const description = { key: "description", label: replying ? "نص الرد" : "وصف التذكرة", min: replying ? 1 : 10 };
  fields.push(description, { key: "attachment", label: "مرفق الدعم الفني", kind: "file", optional: true });
  if (draft.context) {
    const message = /(?:وصف التذكرة|نص الرد|الوصف)\s*[:：]\s*(.+)$/m.exec(draft.context)?.[1];
    prefillValue(draft.values, description, message);
    const kind = namedChoice(draft.context, [
      { value: "technical_issue", labels: ["مشكلة تقنية", "مشكلة فنية"] }, { value: "suggestion", labels: ["اقتراح", "مقترح"] },
    ]);
    if (!replying && kind) draft.values.ticketType ??= kind;
    draft.context = undefined;
  }
  const missing = missingField(fields.filter(field => !field.optional), draft.values);
  if (missing) return ask(missing, fields);
  return review([replying ? `إرسال رد على تذكرة #${ticketId}` : "إرسال تذكرة دعم فني", summary(fields, draft.values)].join("\n"), async () => {
    const file = await storeAttachment(draft, "attachment");
    const attachments = file ? [file.url] : [];
    const description = String(draft.values.description);
    if (ticketId !== undefined) {
      await api.support.addReply({ ticketId, message: description, attachments });
    } else {
      await api.support.createTicket({ ticketType: draft.values.ticketType === "suggestion" ? "suggestion" : "technical_issue", description, attachments });
    }
    return { ...showsChange(ticketId === undefined ? "تم إرسال تذكرة الدعم." : "تم إرسال الرد."), target };
  });
}

async function editProfile(api: RexApis, draft: RexDraft): Promise<RexStep> {
  const fields: RexField[] = [
    { key: "name", label: "الاسم", min: 2, max: 60 },
    { key: "phone", label: "رقم الجوال", kind: "phone" },
    { key: "city", label: "المدينة", min: 2, max: 100 },
  ];
  const context = draft.context && normalize(draft.context);
  if (context && !draft.values.profileField) {
    const field = namedChoice(context, [
      { value: "name", labels: ["اسمي", "الاسم"] }, { value: "phone", labels: ["جوالي", "رقم الجوال"] }, { value: "city", labels: ["مدينتي", "المدينة"] },
    ]);
    if (field) draft.values.profileField = field;
  }
  const key = draft.values.profileField;
  const field = fields.find(item => item.key === key);
  if (!field) return ask(select("profileField", "ما الحقل الذي تريد تحديثه؟", fields.map(item => ({ value: item.key, label: item.label }))));
  if (field.key === "city") {
    const cities = (await api.categories.getCategoryByType({ type: "city" })).values;
    if (cities.length) field.choices = cities.map(city => ({ value: city.nameAr || city.name, label: city.nameAr || city.name }));
  }
  const valueText = draft.context && /(?:اسمي|الاسم|جوالي|رقم الجوال|مدينتي|المدينة)\s*(?:إلى|الى|إلي|:|：)\s*(.+)$/m.exec(draft.context)?.[1];
  prefillValue(draft.values, field, valueText);
  draft.context = undefined;
  const missing = missingField([field], draft.values);
  if (missing) return ask(missing);
  const value = String(draft.values[field.key]);
  return review(`تحديث الملف الشخصي\n${field.label}: ${value}`, async () => {
    await api.auth.updateProfile({ [field.key]: value });
    return { ...showsChange("تم تحديث ملفك الشخصي."), userChanged: true, target: { name: "profile" } };
  });
}

async function notificationAction(api: RexApis, draft: RexDraft): Promise<RexStep> {
  const [page, count] = await Promise.all([api.notifications.getMyNotifications({ page: 1, limit: 15 }), api.notifications.getUnreadCount()]);
  if (draft.intent === "notifications") {
    return reply(`الإشعارات غير المقروءة: ${count}\n${list(page.notifications.slice(0, 5).map(row => row.title), "لا توجد إشعارات.")}`, { name: "notifications" });
  }
  if (!Number(count)) return reply("لا توجد إشعارات غير مقروءة.", { name: "notifications" });
  if (draft.intent === "readNotifications") {
    return review(`تحديد جميع إشعاراتك كمقروءة. العدد الحالي: ${count}.`, async () => {
      await api.notifications.markAllAsRead();
      return showsChange("تم تحديد إشعاراتك كمقروءة.");
    });
  }
  const unread = page.notifications.filter(item => !item.isRead);
  if (!unread.length) return reply("افتح مركز الإشعارات لاختيار الإشعار المطلوب.", { name: "notifications" });
  const selected = unread.find(item => item.id === draft.values.notification);
  if (!selected) return ask(select("notification", "أي إشعار تريد تحديده كمقروء؟", unread.map(item => ({ value: item.id, label: item.title }))));
  return review(`تحديد هذا الإشعار كمقروء\n${selected.title}`, async () => {
    await api.notifications.markAsRead({ id: selected.id });
    return showsChange("تم تحديد الإشعار كمقروء.");
  });
}

async function shipmentAction(api: RexApis, draft: RexDraft): Promise<RexStep> {
  const pending = (await api.shipments.getMyPendingOutbounds()).filter(row => typeof row.outbound.id === "string" && row.outbound.id);
  const label = (row: typeof pending[number]) => `${row.outbound.orderNumber} – ${row.mosqueName} (${row.requestNumber})`;
  if (draft.intent === "shipments" || !pending.length) {
    return reply(list(pending.slice(0, 8).map(label), "لا توجد أوامر إخراج تنتظر تأكيد الاستلام."), { name: "shipments" });
  }
  const key = (row: typeof pending[number]) => `${row.requestId}/${row.outbound.id}`;
  const selected = pending.find(row => key(row) === draft.values.shipment);
  if (!selected) return ask(select("shipment", "أي أمر إخراج تقصد؟", pending.map(row => ({ value: key(row), label: label(row) }))));
  const rejecting = draft.intent === "rejectReceipt";
  const field = { key: "reason", label: "سبب رفض الاستلام", min: 3, max: 500 };
  if (rejecting && !draft.values.reason) return ask(field);
  return review([`${rejecting ? "رفض" : "تأكيد"} استلام أمر الإخراج`, label(selected),
    rejecting ? summary([field], draft.values) : ""].filter(Boolean).join("\n"), async () => {
    const input = { requestId: selected.requestId, outboundOrderId: selected.outbound.id as string };
    const result = rejecting
      ? await api.shipments.rejectOutboundReceipt({ ...input, reason: String(draft.values.reason) })
      : await api.shipments.confirmOutboundReceipt(input);
    return showsChange(result.message);
  });
}

async function sedanaInquiry(api: RexApis, user: NonNullable<TrpcContext["user"]>, draft: RexDraft): Promise<RexStep> {
  if (!sedanaAllowed(user.phone)) return reply("مسار سدانة غير متاح لهذا الحساب.");
  const mosques = await myApprovedMosques(api);
  const mosque = mosques.find(row => row.id === draft.values.mosque);
  if (!mosques.length) return reply("يحتاج تأهيل سدانة مسجدًا معتمدًا.", { name: "mosques" });
  if (!mosque) return ask(select("mosque", "اختر المسجد لتأهيل سدانة", mosques.map(row => ({ value: row.id, label: `${row.name} – ${row.city}` }))));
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
    const program = (await api.programs.getActive()).find(item => item.id === "sedana");
    if (!program) return reply("التقديم على سدانة غير مفعّل حاليًا.");
    return sedanaBasket(api, draft, mosque, program, inquiry.id);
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
  return review(`إرسال تأهيل سدانة لمسجد ${mosque.name}\n${summary(fields, v)}`, async () => {
    await api.sedana.submitInquiry({
      mosqueId: mosque.id, specificNeeds: String(v.needs),
      hasCleaningWarehouse: v.warehouse as "yes" | "no" | "partial",
      hasOperationalPlan: v.plan as "yes" | "no",
      warehouseDetails: String(v.warehouseDetails || "") || null,
      operationalPlanDetails: String(v.planDetails || "") || null,
      additionalNotes: String(v.notes || "") || null,
    });
    return { ...showsChange("تم إرسال استبيان التأهيل للمراجعة."), target };
  });
}

export async function actionStep(api: RexApis, user: NonNullable<TrpcContext["user"]>, draft: RexDraft): Promise<RexStep> {
  switch (draft.intent) {
    case "newRequest": return serviceRequest(api, user, draft);
    case "requestComment": return requestComment(api, user.id, draft);
    case "newMosque": return mosqueRegistration(api, user, draft);
    case "evaluation": return evaluation(api, user.id, draft);
    case "editProfile": return editProfile(api, draft);
    case "notifications": case "readNotifications": case "readNotification": return notificationAction(api, draft);
    case "shipments": case "receive": case "rejectReceipt": return shipmentAction(api, draft);
    case "sedana": return sedanaInquiry(api, user, draft);
    case "mawasim": return mawasimRequest(api, draft);
    case "requests": {
      const hint = draft.hint?.trim();
      const data = await api.requests.getMyRequests({ page: 1, limit: 8, ...(hint ? { search: hint } : {}) });
      const rows = data.requests;
      const exact = hint && rows.find(row => normalize(row.requestNumber) === normalize(hint));
      if (exact) return reply(`الطلب ${exact.requestNumber} حالته ${statusLabel(exact.status)}.`, { name: "requestDetails", id: exact.id });
      return reply(list(rows.map(row => `${row.requestNumber} – ${statusLabel(row.status)}${row.mosqueName ? ` – ${row.mosqueName}` : ""}`),
        hint ? "لم أعثر على طلب بهذا الرقم في حسابك." : "لا توجد طلبات خدمة في حسابك."), { name: "requests" });
    }
    case "mosques": {
      const data = await api.mosques.getMyMosques({ page: 1, limit: 8, ...(draft.hint ? { search: draft.hint } : {}) });
      const exact = draft.hint && data.mosques.find(row => normalize(row.name) === normalize(draft.hint!));
      if (exact) return reply(`${exact.name} – ${exact.city} – ${statusLabel(exact.approvalStatus)}`, { name: "mosqueDetails", id: exact.id });
      return reply(list(data.mosques.map(row => `${row.name} – ${row.city} – ${statusLabel(row.approvalStatus)}`), "لا توجد مساجد مطابقة في حسابك."), { name: "mosques" });
    }
    case "programs": {
      const programs = await api.programs.getActive();
      const exact = draft.hint && programs.find(row => [row.name, row.id].some(name => normalize(name) === normalize(draft.hint!)));
      if (exact) return reply([exact.name, exact.description, conditionsText(exact.conditions)].filter(Boolean).join("\n"), { name: "newRequest", program: exact.id });
      return reply(list(programs.map(row => row.name), "لا توجد برامج مفعّلة حاليًا."), { name: "newRequest" });
    }
    case "profile": return reply(`ملفك الشخصي\nالاسم: ${user.name || "غير مسجل"}\nالمدينة: ${user.city || "غير مسجلة"}`, { name: "profile" });
    case "password": return reply("افتح الملف الشخصي لإدارة كلمة المرور والبيانات الحساسة من النموذج المخصص.", { name: "profile" });
    case "evaluations": {
      const activity = await api.users.getRequesterRelatedActivity({ userId: user.id });
      return reply(list(activity.imamEvaluations.slice(0, 8).map(row => [
        row.requestNumber, row.mosqueName, row.rating == null ? null : `التقييم ${row.rating}`, row.notes?.slice(0, 180),
      ].filter(Boolean).join(" – ")), "لا توجد تقييمات ميدانية مسجلة لحسابك."), { name: "evaluations" });
    }
    case "support": case "newTicket": case "replyTicket": return supportAction(api, draft);
    case "exception": case "mawasimException": {
      const seasonal = draft.intent === "mawasimException";
      const latest = seasonal ? (await api.mawasim.portal()).latestException : await api.requests.getLatestException();
      if (latest?.status === "pending") return reply("لديك طلب استثناء قيد المراجعة.");
      if (!seasonal && !await imamRestriction(api, user)) return reply("لا يوجد طلب حالي يمنعك من تقديم طلب جديد بإجراء الاستثناء المعتاد.");
      if (seasonal && !(await api.mawasim.portal()).activeRequest) return reply("لا يوجد طلب مواسم فعال يتطلب استثناءً.", { name: "mawasim" });
      const reason = { key: "reason", label: "سبب طلب الاستثناء", min: 5, max: 900 };
      const fields: RexField[] = [reason, { key: "attachment", label: "المستند الداعم لطلب الاستثناء", kind: "file", optional: true }];
      const missing = missingField([reason], draft.values);
      if (missing) return ask(missing, fields);
      return review(`إرسال طلب استثناء ${seasonal ? "مواسم" : "لتقديم طلب خدمة"}\n${summary(fields, draft.values)}`, async () => {
        const file = await storeAttachment(draft, "attachment");
        const input = { reason: String(draft.values.reason), attachment: file?.url ?? null };
        if (seasonal) await api.mawasim.submitException(input);
        else await api.requests.submitException(input);
        return showsChange("تم إرسال طلب الاستثناء للمراجعة.");
      });
    }
    case "identity": return reply(sirajIdentity);
    case "help": return reply(`${sirajIdentity}. اسألني عن خطوات خدمة، أو قل لي الإجراء اللي تبي أساعدك فيه.`);
    case "unsupported": return reply(unsupportedReply);
  }
}
