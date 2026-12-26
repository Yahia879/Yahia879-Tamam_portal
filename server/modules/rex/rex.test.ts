import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { TrpcContext } from "../../_core/context";
import { recognizeLocalAction } from "./rex.actions";
import { rexRouter } from "./rex.routes";
import { replyForSpeech, runRexTurn } from "./rex.service";
import { pcmToWav, synthesizeRexSpeech, transcribeRexAudio } from "./rex.provider";
import { sirajIdentity } from "./rex.contract";

const api = vi.hoisted(() => ({
  mosques: {
    getMyMosques: vi.fn(async () => ({
      stats: { pending: 0 },
      mosques: [{ id: 9, name: "مسجد الاختبار", city: "أبها", area: "100", capacity: 80 }],
    })),
    create: vi.fn(async () => ({ mosqueId: 77 })),
  },
  categories: { getCategoryByType: vi.fn(async () => ({ values: [{ name: "Abha", nameAr: "أبها", isActive: true }] })) },
  programs: { getActive: vi.fn(async () => [{ id: "eper", name: "صيانة", requiresMosque: true }]) },
  forms: { getServiceFormConfig: vi.fn(async () => ({ fields: [
    { id: "workDescription", label: "وصف العمل", type: "text", order: 1, isActive: true, required: true },
    { id: "attachment", label: "صورة أو مستند", type: "file", order: 2, isActive: true, required: true },
  ] })) },
  storage: { uploadRequestAttachment: vi.fn(async () => ({ id: 31 })) },
  requests: {
    create: vi.fn(async () => ({ requestId: 41, requestNumber: "MAIN-00041" })),
    getMyRequests: vi.fn(async () => ({ requests: [{ id: 41, requestNumber: "MAIN-00041", status: "pending" }] })),
    getLatestException: vi.fn(async () => null),
    addComment: vi.fn(),
  },
}));

vi.mock("../../db", () => ({ getDb: async () => null }));
vi.mock("../../_core/runtime-log", () => ({ recordServerLog: vi.fn() }));

vi.mock("./rex.repository", () => ({
  rexApis: () => api,
  myApprovedMosques: () => api.mosques.getMyMosques().then(result => result.mosques),
  ownRequest: () => Promise.resolve(undefined),
  sedanaAllowed: () => false,
  statusLabel: () => "قيد المراجعة",
}));

type Context = Parameters<typeof runRexTurn>[0];
type Input = Parameters<typeof runRexTurn>[1];
function context(id: number, role = "service_requester", status = "active") {
  return {
    user: { id, name: "مستفيد", role, status, requesterType: "muezzin", deletedAt: null },
    res: { setHeader: vi.fn() },
  } as unknown as Context;
}

function conversation(id: number) {
  let last: Awaited<ReturnType<typeof runRexTurn>> | undefined;
  const ctx = context(id);
  return async (input: Input) => {
    last = await runRexTurn(ctx, { sessionId: last?.sessionId, messageId: last?.messageId, ...input });
    return last;
  };
}

describe("Rex requester workflows", () => {
  beforeEach(() => vi.stubEnv("REX_GEMINI_API_KEY", ""));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("gives numbered instructions for the current app surface without starting an action", async () => {
    const chat = conversation(1011);
    const mobile = await chat({ text: "يا سِراج، كيف بقدر أنشئ طلب من التطبيق؟", surface: "mobile" });
    expect(mobile.text).toMatch(/^1\. .*«طلباتي».*«تقديم طلب خدمة جديد»/);
    expect(mobile.text).toContain("6. راجع ملخص البيانات ثم اضغط «إرسال الطلب الآن»");
    expect(mobile.target).toEqual({ name: "newRequest" });
    expect(mobile.drafting).toBe(false);
    expect(mobile.choices).toEqual([{ id: "start-offer", label: "إنشاء الطلب مع الوكيل سِراج" }]);
    expect(replyForSpeech(1011, mobile.sessionId, mobile.messageId)).toBe(mobile.text);

    const web = await chat({ text: "كيف بقدر ضيف مسجد؟", surface: "web" });
    expect(web.text).toMatch(/^1\. .*«مساجدي»/);
    expect(web.text).toContain("2. اضغط «تسجيل مسجد جديد»");
    expect(web.text).toContain("3. عبّ البيانات الأساسية، ومنها اسم المسجد ونوعه");
    expect(web.target).toEqual({ name: "newMosque" });
    expect(web.confirmation).toBeUndefined();
    expect(web.drafting).toBe(false);

    const mosqueStatus = await chat({ text: "كيف أعرف حالة اعتماد المسجد؟" });
    expect(mosqueStatus.target).toEqual({ name: "mosques" });
    const outside = await chat({ text: "كيف أفتح حساب بنكي؟" });
    expect(outside.target).toBeUndefined();
    expect(outside.drafting).toBe(false);
  });

  it("guides colloquial questions and keeps the next answer on the same subject", async () => {
    const chat = conversation(1021);
    const request = await chat({ text: "كيف بنشئ طلب من خلال المنصة؟", surface: "mobile" });
    expect(request.text).toContain("تقديم طلب خدمة جديد");
    expect(request.text).toContain("إرسال الطلب الآن");
    expect(request.drafting).toBe(false);
    const mosque = await chat({ text: "أنا ما بعرف كيف أستخدم التطبيق وأريد منك إرشادي إلى كيفية إضافة مسجد", surface: "mobile" });
    expect(mosque.text).toContain("تسجيل مسجد جديد");
    expect(mosque.text).toContain("إرسال طلب تسجيل المسجد");
    expect(mosque.drafting).toBe(false);
    expect(mosque.form).toBeUndefined();
    const where = await chat({ text: "وين الزر بالضبط؟", surface: "mobile" });
    expect(where.text).toContain("مساجدي");
    expect(where.text).not.toContain("أبعاد");
    const next = await chat({ text: "وبعدها؟", surface: "mobile" });
    expect(next.text).toContain("أبعاد مصلى الرجال");
    expect(next.drafting).toBe(false);
    const acknowledgement = await chat({ text: "تمام فهمت" });
    expect(acknowledgement.drafting).toBe(false);
    const consent = await chat({ text: "نعم، ساعدني", mosqueFormVersion: 1 });
    expect(consent.drafting).toBe(true);
    expect(consent.text).toContain("اسم المسجد");
  });

  it("understands a function name after the user requests onboarding and answers friendly questions naturally", async () => {
    const chat = conversation(1022);
    const help = await chat({ text: "أنا لا أعرف كيف أستخدم التطبيق" });
    expect(help.text).toContain("ابدأ من «الرئيسية»");
    const topic = await chat({ text: "إضافة مسجد" });
    expect(topic.text).toContain("إرسال طلب تسجيل المسجد");
    expect(topic.drafting).toBe(false);
    const social = await chat({ text: "كيفك يا سراج؟" });
    expect(social.text).toContain("بخير");
    expect(social.drafting).toBe(false);
    expect((await chat({ text: "معك مين؟" })).text).toBe(sirajIdentity);
  });

  it("grounds semantic decisions on the catalog and refuses action classification for an instructional request", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      const { text, recentGuide, previousMessages } = JSON.parse(body.contents[0].parts[0].text);
      expect(body.systemInstruction.parts[0].text).toContain("واجهة المستفيد");
      const result = text.startsWith("كيف")
        ? { mode: "action", intent: "newRequest", evidence: "بنشئ طلب" }
        : { mode: "guide", topic: "newRequest", focus: "data" };
      if (!text.startsWith("كيف")) {
        expect(recentGuide).toBe("newRequest");
        expect(previousMessages).toContain("كيف بنشئ طلب من خلال المنصة؟");
      }
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] }));
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const chat = conversation(1023);
      const before = api.requests.create.mock.calls.length;
      const guide = await chat({ text: "كيف بنشئ طلب من خلال المنصة؟" });
      expect(guide.text).toContain("تقديم طلب جديد");
      expect(guide.drafting).toBe(false);
      const followup = await chat({ text: "أنا ضايع في النص وأبي أعرف اللي بيسألوني عنه" });
      expect(followup.text).toContain("بيانات مقدم الطلب");
      expect(followup.drafting).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(api.requests.create).toHaveBeenCalledTimes(before);
    } finally { vi.unstubAllGlobals(); }
  });

  it("uses the requested identity verbatim and keeps a guided action as an offer", async () => {
    const chat = conversation(1014);
    const offer = await chat({ text: "كيف أتقدم بطلب صيانة لمسجد الاختبار؟", surface: "mobile" });
    expect(offer.drafting).toBe(false);
    const identity = await chat({ text: "يا سراج شو اسمك؟" });
    expect(identity.text).toBe(sirajIdentity);
    expect(replyForSpeech(1014, identity.sessionId, identity.messageId)).toBe(sirajIdentity);
    expect(identity.choices?.[0]?.id).toBe("start-offer");
    const draft = await chat({ text: "نعم، ساعدني", surface: "mobile", formVersion: 1 });
    expect(draft.drafting).toBe(true);
    expect(draft.text).toContain("الشروط والأحكام لبرنامج صيانة");
    expect(draft.form).toBeUndefined();
    expect(draft.confirmation).toBeUndefined();
    expect(draft.topic).toBe("تقديم طلب خدمة");
  });

  it("accepts a mosque name after the offer and keeps it filled while asking for the service", async () => {
    const chat = conversation(1015);
    await chat({ text: "كيف بقدر أنشئ طلب؟" });
    const draft = await chat({ text: "مسجد الاختبار", formVersion: 1 });
    expect(draft.form?.fields.find(field => field.key === "mosqueId")?.value).toBe(9);
    expect(draft.text).toContain("المسجد المختار مسجد الاختبار");
    expect(draft.text).toContain("الخانات المتبقية: نوع الخدمة");
  });

  it("continues a saved conversation with a new message after session expiry and discards old confirmations", async () => {
    const sessionId = randomUUID();
    const text = await runRexTurn(context(1016), { sessionId, messageId: randomUUID(), text: "من أنت؟" });
    expect(text.sessionId).not.toBe(sessionId);
    expect(text.text).toBe(sirajIdentity);
    const expired = await runRexTurn(context(1016), { sessionId, messageId: randomUUID(), confirmation: randomUUID() });
    expect(expired.text).toContain("انتهت صلاحية الخطوة السابقة");
    expect(expired.drafting).toBe(false);
  });

  it("keeps an in-progress form and accepts its answers after a guidance question", async () => {
    const chat = conversation(1012);
    const first = await chat({ text: "يا سراج أنشئ لي طلب خدمة", formVersion: 1 });
    expect(first.form?.mode).toBe("selection");
    const guide = await chat({ text: "كيف أتابع طلباتي؟", surface: "mobile" });
    expect(guide.text).toMatch(/^1\. افتح «طلباتي»/);
    expect(guide.formId).toBe(first.messageId);
    expect(guide.form).toEqual(first.form);
    expect(guide.drafting).toBe(true);
    const next = await chat({ answers: { program: "eper", mosqueId: 9 } });
    expect(next.text).toContain("الشروط");
  });

  it("collects grouped selections from ordinary chat text and reuses form validation", async () => {
    const chat = conversation(1013);
    const before = api.requests.create.mock.calls.length;
    await chat({ text: "أنشئ لي طلباً", formVersion: 1 });
    const terms = await chat({ text: "أبي خدمة صيانة لمسجد الاختبار", surface: "mobile" });
    expect(terms.text).toContain("الشروط");
    expect(terms.confirmation).toBeUndefined();
    const selection = await chat({ text: "الخطوة السابقة" });
    expect(selection.form?.fields.find(field => field.key === "program")?.value).toBe("eper");
    expect(selection.form?.fields.find(field => field.key === "mosqueId")?.value).toBe(9);
    expect(api.requests.create).toHaveBeenCalledTimes(before);
  });
  it("validates configured required fields and attachments and submits a confirmed request only once", async () => {
    const chat = conversation(1001);
    expect((await chat({ text: "أنشئ لي طلب خدمة" })).text).toContain("المسجد المطلوب");
    expect((await chat({ choice: "option-0" })).text).toContain("نوع الخدمة");
    await chat({ choice: "option-0" });
    expect((await chat({ text: "نعم" })).text).toContain("تحقّق");
    await chat({ text: "أوافق على الشروط" });
    const file = await chat({ text: "صيانة مكبر صوت في المدخل" });
    expect(file.attachment).toBeDefined();
    expect((await chat({ text: "من دون ملف" })).confirmation).toBeUndefined();
    const review = await chat({ attachment: {
      name: "report.pdf", mimeType: "", data: Buffer.from("%PDF-1.7\n").toString("base64"),
    } });
    expect(review.text).toContain("report.pdf");
    expect(api.requests.create).not.toHaveBeenCalled();
    expect((await chat({ text: "نعم" })).messageId).toBe(review.messageId);
    const success = await chat({ confirmation: review.confirmation! });
    expect(success.text).toContain("MAIN-00041");
    expect(api.requests.create).toHaveBeenCalledWith(expect.objectContaining({ mosqueId: 9, programType: "eper" }));
    expect(api.storage.uploadRequestAttachment).toHaveBeenCalledTimes(1);
    expect(api.storage.uploadRequestAttachment).toHaveBeenCalledWith(expect.objectContaining({ requestId: 41, fileName: "report.pdf" }));
    await runRexTurn(context(1001), { sessionId: review.sessionId, messageId: review.messageId, confirmation: review.confirmation! });
    expect(api.requests.create).toHaveBeenCalledTimes(1);
  });

  it("registers a mosque only after review and accepts Arabic numerals", async () => {
    const chat = conversation(1002);
    expect(recognizeLocalAction("أضف مسجد")?.intent).toBe("newMosque");
    const start = await chat({ text: "أضف مسجد", mosqueFormVersion: 1 });
    expect(start.form?.mode).toBe("mosque");
    expect(start.form?.fields.filter(field => !field.optional && !field.visibleWhen).map(field => field.key)).toEqual([
      "name", "mosqueType", "capacity", "menLength", "menWidth", "city", "location",
    ]);
    expect(start.form?.fields.find(field => field.key === "district")?.optional).toBe(true);
    expect(start.form?.fields.find(field => field.key === "location")?.kind).toBe("location");
    expect(start.text).not.toMatch(/خط العرض|خط الطول|الحي|عمر المسجد/);
    const typedPoint = await chat({ text: "18.2164,42.5053" });
    expect(typedPoint.form?.fields.find(field => field.key === "location")?.value).toBeUndefined();
    const answers = { name: "مسجد الاختبار", mosqueType: "jami", city: "أبها", capacity: "١٠٠", menLength: "١٠", menWidth: "١١" };
    const invalid = await chat({ answers: { ...answers, location: "0,42.5053" } });
    expect(invalid.confirmation).toBeUndefined();
    expect(invalid.form?.fields.find(field => field.key === "location")?.error).toContain("الخريطة");
    const review = await chat({ answers: { location: "18.2164,42.5053" } });
    expect(review.text).toContain("110 م²");
    expect(review.confirmation).toBeDefined();
    expect(api.mosques.create).not.toHaveBeenCalled();
    const back = await chat({ back: true });
    expect(back.form?.fields.find(field => field.key === "location")?.value).toBe("18.2164,42.5053");
    const reviewedAgain = await chat({ answers: {} });
    expect(reviewedAgain.confirmation).toBeDefined();
    await chat({ confirmation: reviewedAgain.confirmation! });
    expect(api.mosques.create).toHaveBeenCalledTimes(1);
    expect(api.mosques.create).toHaveBeenCalledWith(expect.objectContaining({ area: 110, capacity: 100, latitude: 18.2164, longitude: 42.5053 }));
  });

  it("asks for women's dimensions only when the prayer hall is selected and retains optional details", async () => {
    const chat = conversation(1031);
    await chat({ text: "سجل مسجد النور في أبها", mosqueFormVersion: 1 });
    const fill = await chat({ answers: {
      mosqueType: "masjid", capacity: 80, menLength: 10, menWidth: 8, location: "18.2,42.4", district: "حي المنارة", hasPrayerHall: true,
    } });
    expect(fill.form?.fields.find(field => field.key === "name")?.value).toBe("مسجد النور");
    expect(fill.text).toContain("طول مصلى النساء بالمتر، عرض مصلى النساء بالمتر");
    expect(fill.text).not.toContain("سعة مصلى النساء");
    expect(fill.confirmation).toBeUndefined();
    const review = await chat({ answers: { womenLength: "٥،٥", womenWidth: "٤", womenCapacity: 25 } });
    expect(review.text).toContain("مساحة مصلى النساء: 22 م²");
    expect(review.text).toContain("الحي: حي المنارة");
    expect(review.text).toContain("سعة مصلى النساء: 25");
    expect(review.confirmation).toBeDefined();
    await chat({ back: true });
    const without = await chat({ answers: { hasPrayerHall: false, womenLength: 999, womenCapacity: 8 } });
    expect(without.confirmation).toBeDefined();
    expect(without.text).not.toMatch(/طول مصلى النساء|سعة مصلى النساء/);
  });

  it("opens the platform registration form for clients without the interactive map", async () => {
    const reply = await conversation(1032)({ text: "أضف مسجدًا" });
    expect(reply.target).toEqual({ name: "newMosque" });
    expect(reply.form).toBeUndefined();
    expect(reply.text).toContain("الخريطة");
  });

  it("shows all active services, terms and configured options without a ten-choice cutoff", async () => {
    const conditions = ["الشرط الأول", "بند توضيحي مفصل. ".repeat(50), "آخر بند من الشروط"];
    const programs = Array.from({ length: 13 }, (_, index) => ({
      id: `program-${index + 1}`, name: `الخدمة ${index + 1}`, requiresMosque: true,
      conditions, description: "الوصف الكامل للخدمة",
    }));
    for (let index = 0; index < 6; index++) api.programs.getActive.mockResolvedValueOnce(programs);
    const options = Array.from({ length: 15 }, (_, index) => ({ label: `الخيار ${index + 1}`, value: `value-${index + 1}` }));
    const config = { fields: [
      { id: "category", label: "صنف الخدمة", type: "select", order: 1, isActive: true, required: true, options, helpText: "التعليمات الكاملة للحقل" },
      { id: "notes", label: "ملاحظات إضافية", type: "textarea", order: 2, isActive: true, required: false },
    ] };
    for (let index = 0; index < 3; index++) api.forms.getServiceFormConfig.mockResolvedValueOnce(config);
    const chat = conversation(1004);
    await chat({ text: "أنشئ لي طلب خدمة" });
    const services = await chat({ choice: "option-0" });
    expect(services.choices).toHaveLength(13);
    const terms = await chat({ choice: "option-12" });
    expect(terms.text).toContain("الخدمة 13");
    expect(terms.text).toContain(conditions.join("\n"));
    const question = await chat({ choice: "option-0" });
    expect(question.choices).toHaveLength(15);
    expect(question.text).toContain("التعليمات الكاملة للحقل");
    await chat({ text: "١٥" });
    const review = await chat({ choice: "skip" });
    expect(review.text).toContain("صنف الخدمة: الخيار 15");
    expect(review.text).toContain("ملاحظات إضافية: لم يُدخل");
    expect(review.text).toContain(conditions.join("\n"));
  });

  it("groups request fields, keeps partial answers when going back and submits only after confirmation", async () => {
    const chat = conversation(1005);
    const start = await chat({ text: "أنشئ لي طلب خدمة", formVersion: 1 });
    expect(start.form?.mode).toBe("selection");
    expect(start.form?.fields.map(field => field.key)).toEqual(["program", "mosqueId"]);
    const terms = await chat({ answers: { program: "eper", mosqueId: 9 } });
    expect(terms.canGoBack).toBe(true);
    const details = await chat({ choice: "option-0" });
    expect(details.form?.fields.map(field => field.key)).toEqual(["data.workDescription", "data.attachment"]);
    const description = "استبدال الإنارة الداخلية";
    const partial = await chat({ answers: { "data.workDescription": description } });
    expect(partial.form?.fields[0]?.value).toBe(description);
    expect(partial.confirmation).toBeUndefined();
    const withFile = await chat({ answers: { "data.workDescription": description }, attachment: {
      fieldKey: "data.attachment", name: "report.pdf", mimeType: "application/pdf",
      data: Buffer.from("%PDF-1.7\n").toString("base64"),
    } });
    expect(withFile.form?.fields[1]?.value).toBe("report.pdf");
    const review = await chat({ answers: { "data.workDescription": description } });
    expect(review.confirmation).toBeDefined();
    expect(review.text).toContain(description);
    expect(review.text).toContain("report.pdf");
    const back = await chat({ back: true });
    expect(back.form?.fields[0]?.value).toBe(description);
    expect(back.form?.fields[1]?.value).toBe("report.pdf");
    await chat({ back: true });
    const again = await chat({ choice: "option-0" });
    expect(again.form?.fields[0]?.value).toBe(description);
    const nextReview = await chat({ answers: { "data.workDescription": description } });
    const previousCreations = api.requests.create.mock.calls.length;
    await chat({ confirmation: nextReview.confirmation! });
    expect(api.requests.create).toHaveBeenCalledTimes(previousCreations + 1);
  });

  it("keeps a user's conversations independent and rejects voice access from other accounts", async () => {
    const ctx = context(1010);
    const first = await runRexTurn(ctx, { text: "أضف مسجد", mosqueFormVersion: 1 });
    const second = await runRexTurn(ctx, { text: "طلباتي" });
    expect(second.sessionId).not.toBe(first.sessionId);
    const continued = await runRexTurn(ctx, { sessionId: first.sessionId, messageId: first.messageId, text: "مسجد التجربة" });
    expect(continued.sessionId).toBe(first.sessionId);
    expect(continued.text).toContain("نوع المسجد");
    await expect(rexRouter.createCaller(context(1011) as TrpcContext).speech({
      sessionId: first.sessionId, messageId: first.messageId,
    })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("restricts access to active requesters and keeps records scoped to the account", async () => {
    await expect(rexRouter.createCaller(context(1003, "super_admin") as TrpcContext).config()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(rexRouter.createCaller(context(1003, "service_requester", "pending") as TrpcContext).config()).rejects.toMatchObject({ code: "FORBIDDEN" });
    const chat = conversation(1003);
    expect((await chat({ text: "أخبرني عن كرة القدم" })).text).toContain("أقدر أرشدك داخل تطبيق منارة");
    await chat({ text: "أضف تعليق على الطلب" });
    const result = await chat({ choice: "option-0" });
    expect(result.text).toContain("غير متاح في حسابك");
    expect(api.requests.addComment).not.toHaveBeenCalled();
  });

  it("uses Fenrir with Saudi delivery metadata and submits the exact visible text", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const visibleText = "أنا الوكيل سِراج. الشروط والأحكام\n" + "يُرجى مراجعة شروط برنامج الخدمة. ".repeat(35) + "\nآخر بند.";
    const mockFetch = vi.fn(async (url: string, init: RequestInit) => {
      const payload = JSON.parse(String(init.body));
      if (url.endsWith("/interactions")) {
        expect(payload.generation_config.speech_config).toEqual([{ voice: "Fenrir" }]);
        expect(payload.input[0].content[0]).toMatchObject({ text: visibleText, annotations: [
          { type: "speech_metadata", style: expect.stringContaining("Saudi Arabian Arabic (ar-SA)") },
        ] });
        expect(payload.store).toBe(false);
        expect(payload.input[0].content[0].annotations[0].style).toContain("Pronounce سِراج as Sirāj");
        return new Response(JSON.stringify({ steps: [{ type: "model_output", content: [
          { type: "audio", data: Buffer.alloc(2_880_000, 1).toString("base64"), sample_rate: 24000 },
        ] }] }));
      }
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [
        { text: "أنشئ لي طلب خدمة" },
      ] } }] }));
    });
    vi.stubGlobal("fetch", mockFetch);
    try {
      const speech = await synthesizeRexSpeech(visibleText);
      const result = Buffer.from(speech.audio, "base64");
      expect(result.toString("ascii", 0, 4)).toBe("RIFF");
      expect(result.readUInt32LE(24)).toBe(24000);
      expect(result.readUInt32LE(40)).toBe(2_880_000);
      await expect(transcribeRexAudio("audio/wav", Buffer.alloc(24).toString("base64"))).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const wav = Buffer.alloc(44);
      wav.write("RIFF");
      wav.write("WAVE", 8);
      expect(await transcribeRexAudio("audio/wav", wav.toString("base64"))).toEqual({ text: "أنشئ لي طلب خدمة" });
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("recovers transient transcription and playback failures over consecutive microphone turns", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const attempts = { transcription: 0, speech: 0 };
    const mockFetch = vi.fn(async (url: string, init: RequestInit) => {
      const operation = url.endsWith("/interactions") ? "speech" : "transcription";
      const count = ++attempts[operation];
      if (count === 1) {
        return operation === "speech" ? new Response(null, { status: 503 })
          : Response.json({ error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "0.35s" }] } }, { status: 429 });
      }
      if (operation === "speech" && count === 2) throw new DOMException("Test timeout", "TimeoutError");
      if (operation === "speech") {
        const input = JSON.parse(String(init.body));
        expect(input.input[0].content[0].text).toContain("الوكيل سِراج");
        return Response.json({ steps: [{ type: "model_output", content: [{ type: "audio", data: "AAABAA==" }] }] });
      }
      const input = JSON.parse(String(init.body));
      expect(input.contents[0].parts[0].inlineData.mimeType).toBe("audio/wav");
      return Response.json({ candidates: [{ content: { parts: [{ text: "من أنت؟" }] } }] });
    });
    vi.stubGlobal("fetch", mockFetch);
    const caller = rexRouter.createCaller(context(1016) as TrpcContext);
    const recording = pcmToWav(Buffer.alloc(24_000, 1)).toString("base64");
    let last: { sessionId: string; messageId: string } | undefined;
    let first: typeof last;
    for (let index = 0; index < 4; index++) {
      const { text } = await caller.transcribe({ audio: recording, mimeType: "audio/wav" });
      const reply = await caller.turn({ ...last, text });
      last = { sessionId: reply.sessionId, messageId: reply.messageId };
      first ??= last;
      const [audio, replay] = await Promise.all([caller.speech(last), caller.speech(last)]);
      expect(audio).toEqual(replay);
      expect(Buffer.from(audio.audio, "base64").toString("ascii", 8, 12)).toBe("WAVE");
    }
    for (let index = 0; index < 18; index++) {
      const reply = await caller.turn({ ...last, text: "شكرًا" });
      last = { sessionId: reply.sessionId, messageId: reply.messageId };
    }
    await expect(caller.speech(first!)).resolves.toMatchObject({ mimeType: "audio/wav" });
    expect(attempts).toEqual({ transcription: 5, speech: 6 });
  });

  it("keeps text usable and distinguishes quota, credentials and network errors by operation", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const mockFetch = vi.fn(async () => Response.json({ error: { details: [{
      "@type": "type.googleapis.com/google.rpc.QuotaFailure",
      violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel", quotaValue: "0" }],
    }] } }, { status: 429 }));
    vi.stubGlobal("fetch", mockFetch);
    const caller = rexRouter.createCaller(context(1017) as TrpcContext);
    const reply = await caller.turn({ text: "من أنت؟" });
    const speech = { sessionId: reply.sessionId, messageId: reply.messageId };
    await expect(caller.speech(speech)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS", message: expect.stringMatching(/تشغيل صوت الوكيل سِراج.*حدّ الاستخدام/),
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    mockFetch.mockImplementationOnce(async () => Response.json({ error: { details: [{
      "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID",
    }] } }, { status: 400 }));
    await expect(caller.transcribe({ audio: pcmToWav(Buffer.alloc(100, 1)).toString("base64"), mimeType: "audio/wav" }))
      .rejects.toMatchObject({ message: expect.stringMatching(/تفريغ التسجيل الصوتي.*مصادقة/) });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    mockFetch.mockImplementationOnce(async () => { throw new TypeError("fetch failed", { cause: { code: "EACCES" } }); });
    const unclear = await caller.turn({ ...speech, text: "ودي أعرف هالموضوع بالتحديد" });
    expect(unclear.text).toMatch(/النموذج الذكي.*الوصول إلى مزوّد الخدمة/);
    expect(mockFetch).toHaveBeenCalledTimes(3);
    mockFetch.mockImplementationOnce(async () => new Response(null, { status: 429, headers: { "Retry-After": "60" } }));
    await expect(caller.speech(speech)).rejects.toMatchObject({ message: expect.stringContaining("حدّ الطلبات") });
    expect(mockFetch).toHaveBeenCalledTimes(4);
    const guide = await caller.turn({ sessionId: unclear.sessionId, messageId: unclear.messageId, text: "كيف أضيف مسجد؟", surface: "mobile" });
    expect(guide.text).toContain("تسجيل مسجد جديد");
    expect(guide.drafting).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(5);
  });

  it("retains the same Fenrir voice and pronunciation when the compatibility API is needed", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const mockFetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/interactions")) return new Response(null, { status: 405 });
      const payload = JSON.parse(String(init.body));
      expect(payload.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Fenrir");
      expect(payload.contents[0].parts[0]).toMatchObject({
        text: "أنا الوكيل سِراج.",
        speechMetadata: { style: expect.stringContaining("Saudi Arabian Arabic (ar-SA)") },
      });
      return Response.json({ candidates: [{ content: { parts: [{ inlineData: { data: "AAABAA==", mimeType: "audio/L16;rate=24000" } }] } }] });
    });
    vi.stubGlobal("fetch", mockFetch);
    await expect(synthesizeRexSpeech("أنا الوكيل سراج.")).resolves.toMatchObject({ mimeType: "audio/wav" });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
