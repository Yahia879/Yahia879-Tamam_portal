import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import type { TrpcContext } from "../../_core/context";
import { readMosqueMapPoint } from "../../../shared/mosqueRegistration";
import { SEASONAL_PLEDGE, SEASONAL_PRE_SUBMIT_NOTICE } from "../../../shared/mawasim";
import { actionStep, contextHint } from "./actions/actions";
import { conditionsText } from "./actions/fields";
import { mawasimSeasonServices } from "./actions/seasonal";
import { rexAttachmentInfo, validateAttachment } from "./actions/attachments";
import { collectAnswers, hasCombinedAnswer } from "./conversation/answers";
import { conversationTitles, isRexFieldVisible, sirajIdentity, type Intent, type RexDraft, type RexField, type RexReply, type RexStep, type RexTurn, type RexValue } from "./siraj-agent.contract";
import { hasPrivateAccountData, interpretSiraj, socialReply } from "./conversation/dialogue";
import { renderGuide, type GuideFocus } from "./conversation/guide";
import { asksAboutMawasimStock, hideMawasimProgramStock, isMawasimDraft, mawasimStockReply } from "./conversation/mawasim-privacy";
import { rexApis, type RexApis } from "./siraj-agent.repository";
import { digits, isCancel, isConfirmation, namedChoice, normalize, readValue, stripAgentAddress, type turnInput } from "./siraj-agent.validation";

export type RexSession = {
  id: string;
  userId: number;
  expires: number;
  draft?: RexDraft;
  field?: RexField;
  review?: { token: string; text: string };
  fields: Map<string, RexField>;
  editing?: boolean;
  last?: RexTurn;
  offer?: { intent: Intent; context: string };
  guide?: { topic?: string; nextFocus?: GuideFocus; awaitingTopic?: boolean };
  recentMessages: string[];
  topic?: string;
  speech: Map<string, string>;
};
type Session = RexSession;
export type RexTurnRuntime = {
  session?: RexSession;
  recentMessages?: string[];
  beforeExecute?: (session: RexSession, turn: RexTurn) => Promise<void>;
};
const lifetime = 20 * 60_000;
const sessions = new Map<string, Session>();
const busy = new Set<number>();
const quota = new Map<string, { until: number; count: number }>();
let nextCleanup = 0;

export function limitRex(userId: number, operation: "text" | "speech" | "transcription") {
  const now = Date.now();
  if (now >= nextCleanup) {
    nextCleanup = now + 60_000;
    quota.forEach((window, key) => { if (window.until <= now) quota.delete(key); });
    sessions.forEach((session, id) => { if (session.expires <= now && !busy.has(session.userId)) sessions.delete(id); });
  }
  const key = `${userId}/${operation}`;
  let window = quota.get(key);
  if (!window || window.until <= now) {
    window = { until: now + 60_000, count: 0 };
    quota.set(key, window);
  }
  if (++window.count > (operation === "text" ? 45 : 12)) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "تم إرسال عدة طلبات خلال وقت قصير. انتظر قليلًا ثم حاول مجددًا." });
  }
}

function clearDraft(session: Session) {
  session.draft = undefined;
  session.field = undefined;
  session.review = undefined;
  session.fields.clear();
  session.editing = undefined;
}

function canGoBackDraft(session: Session) {
  return Boolean(session.draft && !session.editing
    && Array.from(session.fields.keys()).some(key => Object.hasOwn(session.draft!.values, key) && key !== "terms" && key !== "pledge"));
}

function publish(session: Session, reply: RexReply): RexTurn {
  const canGoBack = reply.canGoBack ?? canGoBackDraft(session);
  const turn = { ...reply, topic: reply.topic ?? session.topic, canGoBack, drafting: Boolean(session.draft), sessionId: session.id, messageId: randomUUID() };
  session.last = turn;
  session.expires = Date.now() + lifetime;
  session.speech.set(turn.messageId, reply.text);
  if (session.speech.size > 64) session.speech.delete(session.speech.keys().next().value!);
  return turn;
}

function aside(session: Session, reply: RexReply, includeReview = true): RexTurn {
  const previous = session.draft && session.last;
  if (!previous) return publish(session, reply);
  const { choices, confirmation, attachment, canGoBack, map, target } = previous;
  return publish(session, {
    text: includeReview && session.review ? `${reply.text}\n\n${session.review.text}` : reply.text,
    choices, confirmation, attachment, canGoBack, map, target,
  });
}

async function programGuideDetails(api: RexApis, topic: string | undefined, focus: GuideFocus, context: string) {
  try {
    if (topic === "mawasim") {
      const portal = await api.mawasim.portal();
      const open = portal.seasons.filter(item => item.isOpen);
      if (!open.length) return "التسجيل في مواسم مغلق حاليًا.";
      const details = await Promise.all(open.map(item => item.id === portal.season?.id ? portal : api.mawasim.portal({ seasonId: item.id })));
      return [...details.map(mawasimSeasonServices), SEASONAL_PRE_SUBMIT_NOTICE, SEASONAL_PLEDGE].join("\n");
    }
    if (topic !== "newRequest" && topic !== "programs" && topic !== "sedana") return undefined;
    const programs = await api.programs.getActive();
    if (topic === "sedana") {
      const sedana = programs.find(program => program.id === "sedana");
      return sedana ? [sedana.description, conditionsText(sedana.conditions)].filter(Boolean).join("\n")
        : "التقديم على سدانة غير مفعّل حاليًا.";
    }
    const program = namedChoice(context, programs.map(row => ({ value: row, labels: [row.name] })));
    if (!program) return topic === "programs" && programs.length ? `البرامج المفعّلة حاليًا: ${programs.map(row => row.name).join("، ")}.` : undefined;
    if (focus !== "all" && focus !== "data") return undefined;
    const config = await api.forms.getServiceFormConfig({ serviceId: program.id });
    const fields = config.fields.filter(field => field.isActive && field.required).sort((a, b) => a.order - b.order);
    return fields.length ? `من البيانات التي يعرضها نموذج «${program.name}» ضمن الحقول المطلوبة: ${fields.map(field => field.label).join("، ")}. قد تظهر حقول حسب إجاباتك.` : undefined;
  } catch {
    // The navigation guide still applies when the live form catalog is temporarily unavailable.
    return undefined;
  }
}

function prompt(field: RexField, invalid = false, notice?: string, draft?: RexDraft): RexReply {
  const choiceList = field.choices ?? [];
  const choices = choiceList.map((choice, index) => ({ id: `option-${index}`, label: choice.label }));
  if (field.optional) choices.push({ id: "skip", label: "تخطي" });
  const format = field.numberPrompt ?? (field.kind === "number" ? [
    field.integer ? "اكتب عددًا صحيحًا." : "اكتب رقمًا.",
    field.min !== undefined && field.max !== undefined ? `القيمة من ${field.min} إلى ${field.max}.` : "",
  ].filter(Boolean).join(" ") : field.kind === "date" ? "اكتب التاريخ بصيغة سنة-شهر-يوم." : "");
  const promptText = [
      notice,
      invalid && !field.numberPrompt ? "تحقّق من الإجابة لهذا الحقل." : "",
      field.label,
      field.question,
      field.kind === "file" ? "أرفق صورة JPG أو PNG أو WebP أو ملف PDF (حتى ٥ ميجابايت)." : "",
      format,
      field.optional ? "يمكنك تخطي هذا الحقل." : "",
    ].filter(Boolean).join("\n");
  return {
    promptText,
    text: [promptText, ...choiceList.map((item, index) => `${index + 1}. ${item.label}`)].join("\n"),
    choices,
    ...(field.kind === "file" ? { attachment: rexAttachmentInfo } : {}),
    ...(field.kind === "location" ? { map: {
      city: typeof draft?.values.city === "string" ? draft.values.city : undefined,
      point: typeof draft?.values.location === "string" ? draft.values.location : undefined,
    } } : {}),
  };
}

function present(session: Session, step: RexStep): RexTurn {
  session.field = undefined;
  session.review = undefined;
  if (step.kind === "reply") {
    clearDraft(session);
    return publish(session, step.reply);
  }
  for (const field of step.fields ?? []) session.fields.set(field.key, field);
  if (step.kind === "field") {
    session.field = step.field;
    session.fields.set(step.field.key, step.field);
    return publish(session, prompt(step.field, false, undefined, session.draft));
  }
  const token = randomUUID();
  const canGoBack = canGoBackDraft(session);
  const footer = canGoBack
    ? "يُرجى مراجعة البيانات أعلاه قبل المتابعة. لتأكيد الإرسال اضغط «تأكيد الإرسال» أو قل «أكّد الإرسال»، وللتعديل اضغط «تعديل البيانات»."
    : "يُرجى مراجعة البيانات أعلاه قبل المتابعة. لتأكيد التنفيذ اضغط «تأكيد التنفيذ» أو قل «أكّد التنفيذ».";
  session.review = { token, text: step.text };
  return publish(session, {
    text: `${step.text}\n\n${footer}`,
    confirmation: token,
    canGoBack,
  });
}

function attachFile(draft: RexDraft, key: string, input: NonNullable<z.infer<typeof turnInput>["attachment"]>) {
  const file = validateAttachment(input);
  if (!file) return "تحقّق من صيغة المرفق وحجمه.";
  let total = 0;
  draft.attachments.forEach(item => { total += item.bytes.length; });
  sessions.forEach(current => {
    if (current.draft !== draft) current.draft?.attachments.forEach(item => { total += item.bytes.length; });
  });
  if (total - (draft.attachments.get(key)?.bytes.length ?? 0) + file.bytes.length > 96 * 1024 * 1024) {
    return "خدمة رفع الملفات مشغولة الآن. حاول مرة أخرى.";
  }
  draft.attachments.set(key, file);
  draft.values[key] = file.name;
}

function isExplicitConsent(field: string, raw: string) {
  const words = normalize(raw);
  return field === "terms"
    ? /^(?:اوافق|اوافق علي الشروط|نعم اوافق)$/.test(words)
    : /^(?:اتعهد|اتعهد بصحه البيانات(?: والالتزام بالاجراءات والتصاريح بالتنسيق مع الجمعيه)?|نعم اتعهد)$/.test(words);
}

function updateAnswers(session: Session, answers: Record<string, RexValue>) {
  const draft = session.draft!;
  const keys = Object.keys(answers).filter(key => answers[key] !== draft.values[key]);
  if (draft.intent === "newMosque" && keys.includes("city")) delete draft.values.location;
  if (draft.intent === "newMosque" && answers.hasPrayerHall === false) {
    for (const key of ["womenLength", "womenWidth", "womenCapacity", "womenNotes"]) delete draft.values[key];
  }
  const dependency = keys.find(key => ["program", "mosqueId", "mosque", "request", "ticket", "profileField", "shipment", "season"].includes(key)
    && Object.hasOwn(draft.values, key));
  if (dependency) {
    for (const key of Object.keys(draft.values)) {
      if (key === dependency || (dependency === "program" && key === "mosqueId")
        || (dependency === "mosqueId" && (key === "program" || key === "terms"))) continue;
      delete draft.values[key];
    }
    draft.attachments.clear();
    // Keep only field choices from the current program or record.
    for (const key of Array.from(session.fields.keys())) {
      if ([dependency, "program", "mosqueId"].includes(key)) continue;
      session.fields.delete(key);
    }
  }
  for (const key of keys) if (answers[key] === "") draft.attachments.delete(key);
  Object.assign(draft.values, answers);
}

async function nextQuestion(api: RexApis, user: NonNullable<TrpcContext["user"]>, session: Session) {
  const draft = session.draft!;
  let step = await actionStep(api, user, draft);
  // Information volunteered before a program or condition was selected can
  // only be applied once its actual fields and choices are available.
  const details = draft.pendingDetails;
  for (let index = 0; details && index < 5 && step.kind !== "reply"; index++) {
    const fields = step.fields ?? (step.kind === "field" ? [step.field] : []);
    const answers = await collectAnswers(details, fields, draft);
    if (!Object.keys(answers).length) break;
    updateAnswers(session, answers);
    step = await actionStep(api, user, draft);
  }
  if (step.kind !== "field") draft.pendingDetails = undefined;
  return present(session, step);
}

export async function runRexTurn(ctx: TrpcContext & { user: NonNullable<TrpcContext["user"]> }, input: z.infer<typeof turnInput>, runtime?: RexTurnRuntime) {
  const userId = ctx.user.id;
  limitRex(userId, "text");
  if (busy.has(userId)) throw new TRPCError({ code: "CONFLICT", message: "لحظة، ما زلت أعالج الرسالة السابقة." });
  busy.add(userId);
  let sending = false;
  let sendingMawasim = false;
  let sendingSedana = false;
  let session = runtime ? runtime.session : input.sessionId ? sessions.get(input.sessionId) : undefined;
  const expired = Boolean(session && session.expires <= Date.now());
  if (!session || session.userId !== userId || (!runtime && expired)) {
    const own = Array.from(sessions.values()).filter(item => item.userId === userId).sort((a, b) => a.expires - b.expires);
    if (own.length >= 12) sessions.delete(own[0].id);
    session = { id: randomUUID(), userId, expires: Date.now() + lifetime, speech: new Map(), fields: new Map(), recentMessages: runtime?.recentMessages ?? [] };
  }
  if (!runtime) sessions.set(session.id, session);
  if (runtime) runtime.session = session;
  try {
    if (input.sessionId && input.sessionId !== session.id && (!input.text || isConfirmation(input.text))) {
      return publish(session, { text: "انتهت صلاحية الخطوة السابقة. اكتب ما تبي تسويه عشان تتابع مع الوكيل عِمار في نفس المحادثة." });
    }
    if (session.last && input.messageId !== session.last.messageId) return session.last;
    const api = rexApis(ctx);
    const words = input.text ? stripAgentAddress(normalize(input.text)) : "";
    if (input.cancel || (input.text && isCancel(input.text))) {
      clearDraft(session);
      session.offer = undefined;
      session.guide = undefined;
      return publish(session, { text: "تم إلغاء المسودة. كيف أقدر أساعدك؟" });
    }
    if (asksAboutMawasimStock(words, isMawasimDraft(session.draft) ||
      ["mawasim", "seasonalStatus"].includes(session.guide?.topic ?? "") || session.topic === conversationTitles.mawasim)) {
      return aside(session, { text: mawasimStockReply }, false);
    }
    const requestedEdit = /^(?:ارجع|رجوع|الخطوه السابقه|ارجع للخطوه السابقه|(?:عدل|تعديل) (?:البيانات|القياسات|الابعاد|ابعاد المسجد|الكميه|الكميات)|تعديل)$/.test(words);
    const decision = input.text && !requestedEdit
      ? await interpretSiraj({
        text: input.text,
        previousMessages: session.recentMessages,
        recentGuide: session.guide?.topic,
        awaitingGuideTopic: session.guide?.awaitingTopic,
        pendingOffer: session.offer?.intent,
        activeDraft: session.draft && { intent: session.draft.intent, field: session.field?.label, awaitingConfirmation: Boolean(session.review) },
      }) : undefined;
    const previousText = session.recentMessages.at(-1);
    if (input.text && !hasPrivateAccountData(input.text) && decision && ["action", "guide", "clarify"].includes(decision.mode)) {
      session.recentMessages = [...session.recentMessages, input.text.slice(0, 350)].slice(-4);
    }
    if (decision?.mode === "identity" || decision?.mode === "social") {
      const choices = session.offer && session.last?.choices;
      const text = decision.mode === "social" ? socialReply(decision.social) : sirajIdentity;
      return aside(session, { text, topic: session.topic ?? (decision.mode === "identity" ? conversationTitles.identity : undefined), choices }, false);
    }
    if (decision?.mode === "guide") {
      const focus = decision.focus === "next" && decision.topic === session.guide?.topic ? session.guide?.nextFocus ?? "submission" : decision.focus;
      const priorGuide = session.guide?.topic === decision.topic ? session.offer?.context ?? previousText : undefined;
      const context = [priorGuide, input.text].filter(Boolean).join("\n").slice(-1200);
      const details = await programGuideDetails(api, decision.topic, focus, context);
      const guide = renderGuide(decision.topic, input.surface ?? "web", focus, !session.draft, details);
      session.guide = { topic: decision.topic, nextFocus: guide.nextFocus, awaitingTopic: !decision.topic || decision.topic === "home" };
      session.offer = guide.offer ? { intent: guide.offer, context } : undefined;
      if (!session.draft) session.topic = guide.reply.topic;
      return aside(session, guide.reply, false);
    }
    if (decision?.mode === "decline") {
      session.offer = undefined;
      return publish(session, { text: "على راحتك. إذا احتجت أي مساعدة ثانية، اسألني عن خدمات منارة." });
    }
    if (decision?.mode === "clarify") return aside(session, {
      text: decision.modelFailure ?? "تقصد تبي أشرح لك الخطوات داخل التطبيق، أو تبي أساعدك أبدأ الإجراء؟ قل لي وش تبي تسوي.",
      choices: session.offer && session.last?.choices,
    }, false);
    if (decision?.mode === "unsupported") return aside(session, {
      text: "أقدر أرشدك داخل تطبيق منارة وأساعدك في خدمات المساجد. إذا كان عندك سؤال عن شاشة أو إجراء فيه، قل لي وش تبي تعرف.",
      choices: session.offer && session.last?.choices,
    }, false);
    const draft = session.draft;
    const editing = input.edit || input.back || requestedEdit;
    if (draft && editing) {
      const fields = Array.from(session.fields.values()).filter(field =>
        !["terms", "pledge", "start", "rex-edit-field"].includes(field.key) && isRexFieldVisible(field, draft.values));
      if (!fields.length) return session.last!;
      draft.pendingDetails = undefined;
      session.editing = true;
      return present(session, { kind: "field", field: { key: "rex-edit-field", label: "أي إجابة ترغب بتعديلها؟",
        choices: fields.map(field => ({ label: field.label, value: field.key })) } });
    }
    if (draft && session.review) {
      const current = session.review;
      if (input.text && hasCombinedAnswer(input.text) && !hasPrivateAccountData(input.text)) {
        const optional = Array.from(session.fields.values()).filter(field => field.optional);
        const volunteered = await collectAnswers(input.text, optional, draft);
        if (Object.keys(volunteered).length) {
          updateAnswers(session, volunteered);
          return await nextQuestion(api, ctx.user, session);
        }
      }
      if (input.confirmation !== current.token && !(input.text && isConfirmation(input.text))) return session.last!;
      const step = await actionStep(api, ctx.user, draft);
      if (step.kind !== "review" || step.text !== current.text || expired) return present(session, step);
      clearDraft(session);
      if (runtime?.beforeExecute) {
        const pending = publish(session, { text: "جارٍ تنفيذ الإجراء. إذا لم تظهر النتيجة، تحقّق من حالة السجل قبل إعادة الإرسال." });
        await runtime.beforeExecute(session, pending);
      }
      sending = true;
      sendingMawasim = isMawasimDraft(draft);
      sendingSedana = draft.intent === "sedana" || draft.values.program === "sedana";
      return publish(session, await step.execute());
    }
    if (input.confirmation) return publish(session, { text: "انتهت صلاحية التأكيد. ابدأ الإجراء من جديد." });
    if (draft && session.field) {
      const field = session.field;
      const text = input.text ?? "";
      const repeat = (invalid = false, notice?: string) => publish(session, prompt(field, invalid, notice, draft));
      if (input.attachment) {
        if (field.kind !== "file") return repeat(true);
        const problem = attachFile(draft, field.key, input.attachment);
        if (problem) return repeat(false, problem);
        session.editing = undefined;
        return await nextQuestion(api, ctx.user, session);
      }
      const isConsent = field.key === "terms" || field.key === "pledge";
      const direct = field.kind === "location"
        ? readMosqueMapPoint(input.location) ? input.location : undefined
        : isConsent && !input.choice ? isExplicitConsent(field.key, text) ? true : undefined
          : readValue(field, text, input.choice);
      if (direct === undefined && field.numberPrompt && field.max !== undefined && !input.choice) {
        const quantity = readValue({ ...field, max: Infinity }, text);
        if (typeof quantity === "number" && quantity > field.max) {
          return repeat(false, "الكمية المدخلة تتجاوز حد الإدخال لهذه الخدمة.");
        }
      }
      if (field.key === "rex-edit-field") {
        const chosen = session.fields.get(String(direct));
        if (!chosen) return repeat(true);
        session.fields.delete(field.key);
        return present(session, { kind: "field", field: chosen });
      }
      const fields = session.editing ? [field] : Array.from(session.fields.values());
      const combined = hasCombinedAnswer(text) || (["program", "mosqueId", "season", "mosque"].includes(field.key) && normalize(text).split(" ").length > 3);
      if (field.numberPrompt && direct === undefined && !combined && /^[+-]?\s*\d/.test(digits(text.trim()))) return repeat(true);
      const answers = text && !isConsent && (!input.choice && (combined || direct === undefined))
        ? await collectAnswers(text, fields, draft, field, !hasPrivateAccountData(text)) : {};
      if (direct !== undefined && answers[field.key] === undefined && (!combined || field.choices || isConsent || field.multiline)) {
        answers[field.key] = direct;
      }
      if (!Object.keys(answers).length) return repeat(true);
      if (combined && !session.editing && !hasPrivateAccountData(text)) {
        draft.pendingDetails = [draft.pendingDetails, text].filter(Boolean).join("\n").slice(-1200);
      }
      updateAnswers(session, answers);
      session.editing = undefined;
    } else if (decision?.mode === "action" || decision?.mode === "accept" || input.choice === "start-offer") {
      const offer = session.offer;
      session.offer = undefined;
      const accept = offer && (input.choice === "start-offer" || decision?.mode === "accept");
      const recognized = accept ? { intent: offer.intent, hint: undefined } : decision?.mode === "action" ? decision : undefined;
      if (!recognized) return publish(session, { text: "حدّد الإجراء اللي تبي تبدأه مع الوكيل عِمار." });
      const context = offer?.intent === recognized.intent ? [offer.context, input.text].filter(Boolean).join("\n") : input.text!;
      session.topic = conversationTitles[recognized.intent];
      session.draft = {
        ...recognized, hint: contextHint(recognized.intent, context) || recognized.hint, context,
        values: Object.create(null), attachments: new Map(),
        pendingDetails: input.text && !hasPrivateAccountData(input.text) && hasCombinedAnswer(input.text) ? input.text : undefined,
      };
    }
    if (!session.draft) return publish(session, { text: "اكتب العملية التي تريد تنفيذها." });
    return await nextQuestion(api, ctx.user, session);
  } catch (error) {
    if (error instanceof TRPCError && error.code === "CONFLICT" && !sending) throw error;
    if (sending) {
      const serviceError = error instanceof TRPCError && !error.message.startsWith("[")
        ? sendingMawasim ? hideMawasimProgramStock(error.message) : sendingSedana ? error.message : undefined
        : undefined;
      const text = error instanceof TRPCError && ["BAD_REQUEST", "FORBIDDEN", "NOT_FOUND", "CONFLICT"].includes(error.code)
        ? serviceError || "لم يُقبل الإجراء وفق شروط الخدمة الحالية. راجع حالة السجل في التطبيق قبل المحاولة مرة أخرى."
        : "تعذّر التحقق من نتيجة التنفيذ. راجع قائمة طلباتك أو حالة السجل قبل أن تعيد الإرسال.";
      return publish(session, { text, refresh: true });
    }
    if (error instanceof TRPCError && ["UNAUTHORIZED", "FORBIDDEN"].includes(error.code)) {
      clearDraft(session);
      return publish(session, { text: "الإجراء غير متاح بصلاحيات هذا الحساب." });
    }
    if (session.review) {
      return publish(session, {
        text: "تعذّر التحقق من البيانات الآن. حاول التأكيد مرة أخرى.\n" + session.review.text,
        confirmation: session.review.token,
      });
    }
    return publish(session, session.field
      ? prompt(session.field, false, "تعذّر التحقق من البيانات الآن. حاول مجددًا.", session.draft)
      : { text: "تعذّر جلب البيانات الآن. حاول مرة أخرى." });
  } finally {
    busy.delete(userId);
  }
}

export function replyForSpeech(userId: number, sessionId: string, messageId: string) {
  const session = sessions.get(sessionId);
  const text = session?.userId === userId && session.expires > Date.now() ? session.speech.get(messageId) : undefined;
  if (!text) throw new TRPCError({ code: "NOT_FOUND", message: "انتهت صلاحية هذه الرسالة الصوتية." });
  return text;
}

export function legacyRexSession(userId: number, sessionId?: string) {
  const session = sessionId ? sessions.get(sessionId) : undefined;
  return session?.userId === userId && session.expires > Date.now() ? session : undefined;
}

export function forgetLegacyRexSession(userId: number, sessionId?: string | null) {
  if (sessionId && sessions.get(sessionId)?.userId === userId) sessions.delete(sessionId);
}
