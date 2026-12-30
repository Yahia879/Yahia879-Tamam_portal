import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { TrpcContext } from "../../_core/context";
import { recognizeLocalAction } from "./actions/actions";
import { requesterSpeech } from "./audio/audio-service";
import { rexRouter } from "./siraj-agent.routes";
import { replyForSpeech, runRexTurn, type RexTurnRuntime } from "./siraj-agent.service";
import { pcmToWav, streamRexSpeech, synthesizeRexSpeech } from "./audio/speech";
import { transcribeRexAudio } from "./audio/transcription";
import { sirajIdentity } from "./siraj-agent.contract";
import { defaultSeasonalSettings } from "../../../shared/mawasim";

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
  sedana: {
    getMyInquiryStatus: vi.fn<() => Promise<null | { id: number; status: string; completedRequestId: number | null }>>(),
    submitInquiry: vi.fn(async () => ({ inquiryId: 45 })),
  },
  mawasim: {
    portal: vi.fn(),
    submit: vi.fn(async () => ({ id: 61 })),
  },
}));

vi.mock("../../db", () => ({ getDb: async () => null, getDbPool: async () => undefined }));
vi.mock("../../_core/runtime-log", () => ({ recordServerLog: vi.fn() }));

vi.mock("./siraj-agent.repository", () => ({
  rexApis: () => api,
  myApprovedMosques: () => api.mosques.getMyMosques().then(result => result.mosques),
  ownRequest: () => Promise.resolve(undefined),
  sedanaAllowed: () => false,
  statusLabel: () => "قيد المراجعة",
}));

type Context = Parameters<typeof runRexTurn>[0];
type Input = Parameters<typeof runRexTurn>[1];
function context(id: number, role = "service_requester", status = "active", phone: string | null = "0535922238") {
  return {
    user: { id, name: "مستفيد", role, status, phone, requesterType: "muezzin", deletedAt: null },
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

  it("submits a qualified Sedana basket from a transcribed mobile command and refuses a used qualification", async () => {
    const chat = conversation(1070);
    api.programs.getActive.mockResolvedValue([{ id: "sedana", name: "سدانة", requiresMosque: true, conditions: ["شروط التشغيل"] } as never]);
    api.sedana.getMyInquiryStatus.mockResolvedValue({ id: 65, status: "approved", completedRequestId: null });
    api.categories.getCategoryByType.mockResolvedValue({ values: [{
      id: 15, name: "Soap", nameAr: "صابون", isActive: true, metadata: { unit: "لتر", monthlyLimit: 3 },
    } as never] });
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: "قدم لي طلب سدانة" }] } }] })));
    const transcript = await transcribeRexAudio("audio/wav", pcmToWav(Buffer.alloc(512)).toString("base64"));
    vi.stubEnv("REX_GEMINI_API_KEY", "");
    const choose = async (turn: Awaited<ReturnType<typeof chat>>, label: string) =>
      chat({ surface: "mobile", choice: turn.choices!.find(choice => choice.label.includes(label))!.id });
    api.requests.create.mockClear();
    try {
      let turn = await chat({ surface: "mobile", text: transcript.text });
      turn = await choose(turn, "مسجد الاختبار");
      expect(turn.text).toContain("شروط التشغيل");
      turn = await choose(turn, "أوافق");
      turn = await choose(turn, "صابون");
      turn = await choose(turn, "شهري");
      turn = await chat({ text: "2", surface: "mobile" });
      expect(turn.text).toContain("تحقّق من الإجابة");
      turn = await chat({ text: "3.5 لتر", surface: "mobile" });
      turn = await choose(turn, "مراجعة سلة");
      expect(turn.text).toContain("صابون – 3.5 لتر");
      expect(api.requests.create).not.toHaveBeenCalled();
      const sent = await chat({ confirmation: turn.confirmation!, surface: "mobile" });
      expect(sent.text).toContain("MAIN-00041");
      expect(api.requests.create).toHaveBeenCalledOnce();
      api.sedana.getMyInquiryStatus.mockResolvedValue({ id: 65, status: "approved", completedRequestId: 41 });
      const retry = await choose(await chat({ text: "قدم طلب سدانة", surface: "mobile" }), "مسجد الاختبار");
      expect(retry.text).toContain("سبق ربط تأهيل");
      expect(api.requests.create).toHaveBeenCalledOnce();
    } finally {
      api.programs.getActive.mockResolvedValue([{ id: "eper", name: "صيانة", requiresMosque: true }]);
      api.categories.getCategoryByType.mockResolvedValue({ values: [{ name: "Abha", nameAr: "أبها", isActive: true }] });
      api.requests.create.mockClear();
    }
  });

  it.each(["web", "mobile"] as const)("keeps Mawasim stock private for the full %s conversation", async (surface) => {
    const settings = defaultSeasonalSettings();
    settings.services.carpet = { ...settings.services.carpet, enabled: true, capacity: 40_000, perMosqueLimit: 10_000 };
    settings.services.water = { ...settings.services.water, enabled: true, capacity: 73129, perMosqueLimit: 5 };
    const season = { id: 6, title: "موسم رمضان", isOpen: true, settings };
    const otherSeason = { ...season, id: 7, title: "موسم الأضحى" };
    const portal = {
      season, seasons: [season, otherSeason, { ...season, id: 8, title: "موسم مغلق", isOpen: false }],
      latestException: null, activeRequest: null, allRequests: [],
      eligible: [{ id: 9, name: "مسجد الاختبار", city: "أبها", district: "الحي", address: "العنوان",
        capacity: 75, menLengthCm: 1000, menWidthCm: 1000, hasPrayerHall: false }],
      requestableServices: ["carpet", "water"],
    };
    api.mawasim.portal.mockImplementation(async (input?: { seasonId: number }) =>
      ({ ...portal, season: input?.seasonId === otherSeason.id ? otherSeason : season }));
    api.mawasim.submit.mockClear();
    const userId = surface === "web" ? 1071 : 1072;
    const send = conversation(userId);
    const chat = async (input: Input) => {
      const turn = await send({ ...input, surface });
      expect(JSON.stringify(turn)).not.toMatch(/73129|40000|100000000|المتاح في الموسم:|المتاح في الموسم \d/);
      expect(replyForSpeech(userId, turn.sessionId, turn.messageId)).toBe(turn.text);
      return turn;
    };
    const choose = (turn: Awaited<ReturnType<typeof chat>>, label: string) =>
      chat({ choice: turn.choices!.find(choice => choice.label.includes(label))!.id });
    const catalog = await choose(await chat({ text: "مواسم" }), "عرض المواسم المتاحة وخدماتها");
    expect(catalog.text).toBe("موسم رمضان\n• غسيل الفرش\n• سقيا الماء\n\nموسم الأضحى\n• غسيل الفرش\n• سقيا الماء");
    const stock = await chat({ text: "وكم باقي عندكم من كراتين؟" });
    expect(stock.text).toContain("خاصة بإدارة البرنامج");
    const guide = await chat({ text: "كيف أقدم طلب مواسم؟" });
    expect(guide.drafting).toBe(false);
    expect(guide.text).toContain(season.title);
    const conditions = await chat({ text: "ما شروط مواسم؟" });
    expect(conditions.drafting).toBe(false);
    expect(conditions.text).toContain("لحصر الاحتياج");
    let command = "قدم لي طلب مواسم";
    if (surface === "mobile") {
      vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: command }] } }] })));
      command = (await transcribeRexAudio("audio/wav", pcmToWav(Buffer.alloc(512)).toString("base64"))).text;
      vi.stubEnv("REX_GEMINI_API_KEY", "");
    }
    let turn = await chat({ text: command });
    turn = await choose(turn, season.title);
    turn = await choose(turn, "مسجد الاختبار");
    turn = await choose(turn, "نعم");
    turn = await choose(turn, "نعم");
    turn = await choose(turn, "متابعة دون طلب إضافي");
    expect(turn.text).toBe("كمية سقيا الماء (كرتون)\nيرجى إدخال رقم موجب.");
    expect(await chat({ text: "كم المتبقي للموسم من كراتين؟" }))
      .toMatchObject({ drafting: true, text: expect.stringContaining("خاصة بإدارة البرنامج") });
    for (const text of ["0", "-3", "2.5", "6 لتر"]) {
      expect((await chat({ text })).text).toContain("يرجى إدخال رقم موجب");
    }
    expect((await chat({ text: "100000001" })).text).toContain("تتجاوز حد الإدخال");
    turn = await chat({ text: "٦ كراتين" });
    turn = await choose(turn, "أتعهد");
    expect(turn.text).toContain("10 × 10 متر");
    expect(turn.text).toContain("سقيا الماء: 6 كرتون (تتجاوز حد اعتماد المسجد");
    expect(api.mawasim.submit).not.toHaveBeenCalled();
    turn = await chat({ text: "عدل الأبعاد" });
    turn = await choose(turn, "طول مصلى الرجال");
    turn = await chat({ text: "12 متر" });
    expect(turn.text).toContain("12 × 10 متر");
    expect(turn.text).toContain("سيُحدّث النظام بيانات المسجد");
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const tts = vi.fn(async (_url: string, init: RequestInit) => {
      const input = JSON.parse(String(init.body));
      expect(input.input[0].content[0].text).toBe(turn.text);
      expect(input.generation_config.speech_config).toEqual([{ voice: "Fenrir" }]);
      return Response.json({ steps: [{ type: "model_output", content: [{ type: "audio", data: "AAABAA==" }] }] });
    });
    vi.stubGlobal("fetch", tts);
    await expect(requesterSpeech(userId, { sessionId: turn.sessionId, messageId: turn.messageId }))
      .resolves.toMatchObject({ mimeType: "audio/wav" });
    expect(tts).toHaveBeenCalledOnce();
    vi.stubEnv("REX_GEMINI_API_KEY", "");
    const sent = await chat({ confirmation: turn.confirmation! });
    expect(sent.text).toContain("تم إرسال طلب مواسم");
    expect(api.mawasim.submit).toHaveBeenCalledOnce();
    expect(api.mawasim.submit).toHaveBeenCalledWith(expect.objectContaining({
      seasonId: 6, mosqueId: 9, requested: { carpet: 12000, water: 6 },
      snapshot: expect.objectContaining({ men: { lengthCm: 1200, widthCm: 1000 } }),
    }));
    api.mawasim.portal.mockResolvedValue({ ...portal, activeRequest: { id: 61, status: "submitted" } });
    const duplicate = await chat({ text: "قدم لي طلب مواسم" });
    expect(duplicate.text).toContain("طلب مواسم فعّال");
    expect(api.mawasim.submit).toHaveBeenCalledOnce();
  });

  it("gives numbered instructions for the current app surface without starting an action", async () => {
    const chat = conversation(1011);
    const mobile = await chat({ text: "يا عِمار، كيف بقدر أنشئ طلب من التطبيق؟", surface: "mobile" });
    expect(mobile.text).toMatch(/^1\. .*«طلباتي».*«تقديم طلب خدمة جديد»/);
    expect(mobile.text).toContain("6. راجع ملخص البيانات ثم اضغط «إرسال الطلب الآن»");
    expect(mobile.target).toEqual({ name: "newRequest" });
    expect(mobile.drafting).toBe(false);
    expect(mobile.choices).toEqual([{ id: "start-offer", label: "إنشاء الطلب مع الوكيل عِمار" }]);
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
    expect(mosque).not.toHaveProperty("form");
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
    expect(draft).not.toHaveProperty("form");
    expect(draft.confirmation).toBeUndefined();
    expect(draft.topic).toBe("تقديم طلب خدمة");
  });

  it("accepts a mosque name after the offer and keeps it filled while asking for the service", async () => {
    const chat = conversation(1015);
    await chat({ text: "كيف بقدر أنشئ طلب؟" });
    const draft = await chat({ text: "مسجد الاختبار" });
    expect(draft.text).toContain("نوع الخدمة");
    const terms = await chat({ text: "صيانة" });
    expect(terms.text).toContain("الشروط");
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

  it("returns to the active question after giving guidance", async () => {
    const chat = conversation(1012);
    const first = await chat({ text: "يا سراج أنشئ لي طلب خدمة" });
    expect(first.text).toContain("نوع الخدمة");
    expect(first).not.toHaveProperty("form");
    const guide = await chat({ text: "كيف أتابع طلباتي؟", surface: "mobile" });
    expect(guide.text).toMatch(/^1\. افتح «طلباتي»/);
    expect(guide.choices).toEqual(first.choices);
    expect(guide.drafting).toBe(true);
    const next = await chat({ text: "أبي خدمة صيانة لمسجد الاختبار" });
    expect(next.text).toContain("الشروط");
    expect(next.confirmation).toBeUndefined();
  });

  it("validates configured required fields and attachments and submits a confirmed request only once", async () => {
    const chat = conversation(1001);
    expect((await chat({ text: "أنشئ لي طلب خدمة" })).text).toContain("نوع الخدمة");
    expect((await chat({ choice: "option-0" })).text).toContain("أي مسجد");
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

  it("asks only for required mosque information, accepts multiple answers and uses a map", async () => {
    const chat = conversation(1002);
    expect(recognizeLocalAction("أضف مسجد")?.intent).toBe("newMosque");
    const start = await chat({ text: "أضف مسجد" });
    expect(start.text).toBe("اسم المسجد");
    expect(start).not.toHaveProperty("form");
    const afterName = await chat({ text: "مسجد النور" });
    expect(afterName.text).toContain("نوع المسجد");
    const map = await chat({ text: "نوع المسجد: جامع، السعة: ١٠٠، طول المسجد: ١٠ متر، عرض المسجد: ١١، المدينة: أبها" });
    expect(map.map?.city).toBe("أبها");
    const typed = await chat({ text: "18.2164,42.5053" });
    expect(typed.map).toEqual(map.map);
    expect(typed.confirmation).toBeUndefined();
    const invalid = await chat({ location: "0,42.5053" });
    expect(invalid.confirmation).toBeUndefined();
    const review = await chat({ location: "18.2164,42.5053" });
    expect(review.text).toContain("110 م²");
    expect(review.confirmation).toBeDefined();
    expect(api.mosques.create).not.toHaveBeenCalled();
    const edit = await chat({ edit: true });
    const number = edit.choices?.find(choice => choice.label.includes("السعة التقديرية"));
    await chat({ choice: number!.id });
    const edited = await chat({ text: "١٢٠" });
    expect(edited.text).toContain("110 م²");
    await chat({ confirmation: edited.confirmation! });
    expect(api.mosques.create).toHaveBeenCalledWith(expect.objectContaining({ area: 110, capacity: 120, latitude: 18.2164, longitude: 42.5053 }));
  });

  it("collects women's dimensions when volunteered and skips optional questions", async () => {
    const chat = conversation(1031);
    await chat({ text: "سجل مسجد النور في أبها" });
    const question = await chat({ text: "نوع المسجد: مسجد، السعة: ٨٠، طول المسجد: ١٠، عرض المسجد: ٨، الحي: حي المنارة، مصلى النساء: نعم" });
    expect(question.text).toContain("طول مصلى النساء");
    expect(question.text).not.toContain("سعة مصلى النساء");
    const map = await chat({ text: "طول مصلى النساء: ٥٫٥، عرض مصلى النساء: ٤، سعة مصلى النساء: ٢٥" });
    expect(map.map).toBeDefined();
    const review = await chat({ location: "18.2,42.4" });
    expect(review.text).toContain("مساحة مصلى النساء: 22 م²");
    expect(review.text).toContain("الحي: حي المنارة");
    expect(review.text).toContain("سعة مصلى النساء: 25");
  });

  it("shows all active services, terms and configured options without a ten-choice cutoff", async () => {
    const conditions = ["الشرط الأول", "بند توضيحي مفصل. ".repeat(50), "آخر بند من الشروط"];
    const programs = Array.from({ length: 13 }, (_, index) => ({
      id: `program-${index + 1}`, name: `الخدمة ${index + 1}`, requiresMosque: true,
      conditions, description: "الوصف الكامل للخدمة",
    }));
    for (let index = 0; index < 5; index++) api.programs.getActive.mockResolvedValueOnce(programs);
    const options = Array.from({ length: 15 }, (_, index) => ({ label: `الخيار ${index + 1}`, value: `value-${index + 1}` }));
    const config = { fields: [
      { id: "category", label: "صنف الخدمة", type: "select", order: 1, isActive: true, required: true, options, helpText: "التعليمات الكاملة للحقل" },
      { id: "notes", label: "ملاحظات إضافية", type: "textarea", order: 2, isActive: true, required: false },
    ] };
    for (let index = 0; index < 2; index++) api.forms.getServiceFormConfig.mockResolvedValueOnce(config);
    const chat = conversation(1004);
    const services = await chat({ text: "أنشئ لي طلب خدمة" });
    expect(services.choices).toHaveLength(13);
    const mosque = await chat({ choice: "option-12" });
    expect(mosque.choices).toHaveLength(1);
    const terms = await chat({ choice: "option-0" });
    expect(terms.text).toContain("الخدمة 13");
    expect(terms.text).toContain(conditions.join("\n"));
    const question = await chat({ choice: "option-0" });
    expect(question.choices).toHaveLength(15);
    expect(question.text).toContain("التعليمات الكاملة للحقل");
    const review = await chat({ text: "١٥" });
    expect(review.text).toContain("صنف الخدمة: الخيار 15");
    expect(review.text).toContain("ملاحظات إضافية: لم يُدخل");
    expect(review.text).toContain(conditions.join("\n"));
  });

  it("remembers a description volunteered before terms and edits it without removing the attachment", async () => {
    const chat = conversation(1005);
    const start = await chat({ text: "أنشئ لي طلب صيانة لمسجد الاختبار، وصف العمل: استبدال الإنارة الداخلية" });
    expect(start.text).toContain("الشروط");
    const file = await chat({ text: "أوافق على الشروط" });
    expect(file.attachment).toBeDefined();
    const review = await chat({ attachment: {
      name: "extra.pdf", mimeType: "application/pdf", data: Buffer.from("%PDF-1.7\n").toString("base64"),
    } });
    expect(review.text).toContain("استبدال الإنارة الداخلية");
    const edit = await chat({ back: true });
    const field = edit.choices?.find(choice => choice.label === "وصف العمل");
    await chat({ choice: field!.id });
    const next = await chat({ text: "إصلاح الإنارة الخارجية" });
    expect(next.text).toContain("إصلاح الإنارة الخارجية");
    expect(next.text).toContain("extra.pdf");
    expect(next.confirmation).not.toBe(review.confirmation);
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
    await expect(rexRouter.createCaller(context(1003, "service_requester", "active", "0501234567") as TrpcContext).config()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(rexRouter.createCaller(context(1003, "service_requester", "active", null) as TrpcContext).config()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(rexRouter.createCaller(context(1003, "service_requester", "active", "+966 53 592 2238") as TrpcContext).config()).resolves.toMatchObject({ historySync: 1 });
    await expect(rexRouter.createCaller(context(1003, "service_requester", "active", "0535922238") as TrpcContext).config()).resolves.toMatchObject({ historySync: 1 });
    const chat = conversation(1003);
    expect((await chat({ text: "أخبرني عن كرة القدم" })).text).toContain("أقدر أرشدك داخل تطبيق منارة");
    await chat({ text: "أضف تعليق على الطلب" });
    const result = await chat({ choice: "option-0" });
    expect(result.text).toContain("غير متاح في حسابك");
    expect(api.requests.addComment).not.toHaveBeenCalled();
  });

  it("uses Fenrir with Saudi delivery metadata and submits the exact visible text", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const visibleText = "أنا الوكيل عِمار. الشروط والأحكام\n" + "يُرجى مراجعة شروط برنامج الخدمة. ".repeat(35) + "\nآخر بند.";
    const mockFetch = vi.fn(async (url: string, init: RequestInit) => {
      const payload = JSON.parse(String(init.body));
      if (url.endsWith("/interactions")) {
        expect(payload.generation_config.speech_config).toEqual([{ voice: "Fenrir" }]);
        expect(payload.input[0].content[0]).toMatchObject({ text: visibleText, annotations: [
          { type: "speech_metadata", style: expect.stringContaining("Saudi Arabian Arabic (ar-SA)") },
        ] });
        expect(payload.store).toBe(false);
        expect(payload.input[0].content[0].annotations[0].style).toContain("Pronounce عِمار as ʿImār");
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
        expect(input.input[0].content[0].text).toContain("الوكيل عِمار");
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
      code: "TOO_MANY_REQUESTS", message: expect.stringMatching(/تشغيل صوت الوكيل عِمار.*حدّ الاستخدام/),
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
        text: "أنا الوكيل عِمار.",
        speechMetadata: { style: expect.stringContaining("Saudi Arabian Arabic (ar-SA)") },
      });
      return Response.json({ candidates: [{ content: { parts: [{ inlineData: { data: "AAABAA==", mimeType: "audio/L16;rate=24000" } }] } }] });
    });
    vi.stubGlobal("fetch", mockFetch);
    await expect(synthesizeRexSpeech("أنا الوكيل سراج.")).resolves.toMatchObject({ mimeType: "audio/wav" });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("delivers audio before synthesis finishes and shares it across listeners and replays", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const encoder = new TextEncoder();
    const pcm = Buffer.alloc(72_000, 1);
    let finish!: () => void;
    const mockFetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(body).toMatchObject({ stream: true, generation_config: { speech_config: [{ voice: "Fenrir" }] } });
      expect(body.input[0].content[0].annotations[0].style).toContain("Saudi Arabian Arabic");
      const audio = encoder.encode(`data: ${JSON.stringify({ delta: { type: "audio", data: pcm.toString("base64") } })}\n\n`);
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(audio.subarray(0, 100));
          controller.enqueue(audio.subarray(100));
          finish = () => {
            controller.enqueue(audio);
            controller.enqueue(encoder.encode('data: {"event_type":"interaction.completed","interaction":{"status":"completed"}}\n\n'));
            controller.close();
          };
        },
      }), { headers: { "content-type": "text/event-stream" } });
    });
    vi.stubGlobal("fetch", mockFetch);
    const turn = await runRexTurn(context(1040), { text: "من أنت؟" });
    const input = { sessionId: turn.sessionId, messageId: turn.messageId };
    const left = vi.fn();
    const right = vi.fn();
    const first = requesterSpeech(1040, input, { signal: new AbortController().signal, output: left });
    await vi.waitFor(() => expect(left).toHaveBeenCalledTimes(1));
    const second = requesterSpeech(1040, input, { signal: new AbortController().signal, output: right });
    expect(right).toHaveBeenCalledTimes(1);
    finish();
    const results = await Promise.all([first, second]);
    expect(results[0]).toEqual(results[1]);
    expect(Buffer.from(results[0].audio, "base64").subarray(44)).toEqual(Buffer.concat([pcm, pcm]));
    expect(left).toHaveBeenCalledTimes(2);
    expect(right).toHaveBeenCalledTimes(2);
    await expect(requesterSpeech(1040, input)).resolves.toEqual(results[0]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("cancels the provider when all listeners leave and retries playback with a new connection", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const mockFetch = vi.fn(async (_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", mockFetch);
    const turn = await runRexTurn(context(1041), { text: "من أنت؟" });
    const input = { sessionId: turn.sessionId, messageId: turn.messageId };
    const left = new AbortController();
    const right = new AbortController();
    const first = requesterSpeech(1041, input, { signal: left.signal, output: vi.fn() });
    const second = requesterSpeech(1041, input, { signal: right.signal, output: vi.fn() });
    const settled = Promise.allSettled([first, second]);
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    left.abort();
    expect(mockFetch.mock.calls[0][1].signal?.aborted).toBe(false);
    right.abort();
    expect((await settled).every(result => result.status === "rejected")).toBe(true);
    const replay = new AbortController();
    const third = requesterSpeech(1041, input, { signal: replay.signal, output: vi.fn() });
    const rejected = expect(third).rejects.toBeDefined();
    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    replay.abort();
    await rejected;
  });

  it("falls back to Fenrir audio and replaces a partial response after a stream interruption", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const mockFetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(body.generation_config.speech_config).toEqual([{ voice: "Fenrir" }]);
      if (body.stream) return new Response(null, { status: 405 });
      return Response.json({ steps: [{ type: "model_output", content: [{ type: "audio", data: "AAABAA==" }] }] });
    });
    vi.stubGlobal("fetch", mockFetch);
    const output = vi.fn();
    await expect(streamRexSpeech("الوكيل عِمار", output, new AbortController().signal)).resolves.toMatchObject({ mimeType: "audio/wav" });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(output).not.toHaveBeenCalled();

    mockFetch.mockClear().mockResolvedValueOnce(new Response(
      `data: ${JSON.stringify({ delta: { type: "audio", data: Buffer.alloc(72_000).toString("base64") } })}\n\n`
      + 'data: {"event_type":"error"}\n\n',
      { headers: { "content-type": "text/event-stream" } },
    ));
    const complete = await streamRexSpeech("الوكيل عِمار", output, new AbortController().signal);
    expect(output).toHaveBeenCalledTimes(2);
    expect(output).toHaveBeenNthCalledWith(2, complete.audio, true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("does not request a second synthesis if Gemini reports its quota during streaming", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const output = vi.fn();
    const mockFetch = vi.fn(async () => new Response(
      `data: ${JSON.stringify({ delta: { type: "audio", data: Buffer.alloc(72_000).toString("base64") } })}\n\n`
      + 'data: {"event_type":"error","error":{"status":"RESOURCE_EXHAUSTED"}}\n\n',
      { headers: { "content-type": "text/event-stream" } },
    ));
    vi.stubGlobal("fetch", mockFetch);
    await expect(streamRexSpeech("الوكيل عِمار", output, new AbortController().signal)).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(output).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("completes consecutive recorded turns with streamed playback and cached replay", async () => {
    vi.stubEnv("REX_GEMINI_API_KEY", "test-key");
    const mockProvider = vi.fn(async (url: string) => {
      if (!url.endsWith("/interactions")) return Response.json({ candidates: [{ content: { parts: [{ text: "من أنت؟" }] } }] });
      const part = `data: ${JSON.stringify({ delta: { type: "audio", data: Buffer.alloc(72_000, 1).toString("base64") } })}\n\n`;
      return new Response(part + part + 'data: {"event_type":"interaction.completed","interaction":{"status":"completed"}}\n\n',
        { headers: { "content-type": "text/event-stream" } });
    });
    vi.stubGlobal("fetch", mockProvider);
    const chat = conversation(1042);
    const recording = pcmToWav(Buffer.alloc(24_000, 1)).toString("base64");
    for (let index = 0; index < 4; index++) {
      const { text } = await transcribeRexAudio("audio/wav", recording);
      const turn = await chat({ text });
      const input = { sessionId: turn.sessionId, messageId: turn.messageId };
      const onAudio = vi.fn();
      const complete = await requesterSpeech(1042, input, { signal: new AbortController().signal, output: onAudio });
      expect(turn.text).toBe(sirajIdentity);
      expect(onAudio).toHaveBeenCalledTimes(2);
      expect(Buffer.from(complete.audio, "base64").readUInt32LE(40)).toBe(144_000);
      await expect(requesterSpeech(1042, input)).resolves.toEqual(complete);
    }
    expect(mockProvider).toHaveBeenCalledTimes(8);
  });

  it("resumes a shared request and its attachment on web, refreshing an expired confirmation", async () => {
    const ctx = context(1061);
    const runtime: RexTurnRuntime = {};
    let last: Awaited<ReturnType<typeof runRexTurn>> | undefined;
    const ask = async (input: Input) => {
      last = await runRexTurn(ctx, { ...input, surface: "mobile", sessionId: last?.sessionId, messageId: last?.messageId }, runtime);
      return last;
    };
    await ask({ text: "أنشئ لي طلب صيانة لمسجد الاختبار" });
    await ask({ text: "أوافق على الشروط" });
    await ask({ text: "صيانة الإنارة الداخلية" });
    const review = await ask({ attachment: { name: "shared.pdf", mimeType: "application/pdf",
      data: Buffer.from("%PDF-1.7\n").toString("base64") } });
    expect(review.text).toContain("shared.pdf");
    expect(review.confirmation).toBeDefined();
    const saved = runtime.session!;
    const creationCount = api.requests.create.mock.calls.length;
    const beforeExecute = vi.fn(async () => {
      expect(api.requests.create).toHaveBeenCalledTimes(creationCount);
    });
    const restored: RexTurnRuntime = {
      session: { ...saved, expires: Date.now() - 1, fields: new Map(saved.fields), speech: new Map() },
      beforeExecute,
    };
    const refreshed = await runRexTurn(ctx, {
      surface: "web", sessionId: review.sessionId, messageId: review.messageId, confirmation: review.confirmation!,
    }, restored);
    expect(refreshed.sessionId).toBe(review.sessionId);
    expect(refreshed.text).toContain("shared.pdf");
    expect(refreshed.confirmation).not.toBe(review.confirmation);
    expect(beforeExecute).not.toHaveBeenCalled();
    const success = await runRexTurn(ctx, {
      surface: "web", sessionId: refreshed.sessionId, messageId: refreshed.messageId, confirmation: refreshed.confirmation!,
    }, restored);
    expect(success.text).toContain("MAIN-00041");
    expect(beforeExecute).toHaveBeenCalledTimes(1);
    expect(api.storage.uploadRequestAttachment).toHaveBeenLastCalledWith(expect.objectContaining({ fileName: "shared.pdf" }));
  });
});
