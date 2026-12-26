import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import type { TrpcContext } from "../../_core/context";
import { readMosqueMapPoint } from "../../../shared/mosqueRegistration";
import { actionStep, contextHint } from "./rex.actions";
import { rexAttachmentInfo, validateAttachment } from "./rex.attachments";
import { conversationTitles, isRexFieldVisible, sirajIdentity, type Intent, type RexDraft, type RexField, type RexReply, type RexStep, type RexTurn, type RexValue } from "./rex.contract";
import { hasPrivateAccountData, interpretSiraj, socialReply } from "./rex.dialogue";
import { renderGuide, type GuideFocus } from "./rex.guide";
import { extractFormAnswers } from "./rex.provider";
import { rexApis, type RexApis } from "./rex.repository";
import { digits, isCancel, isConfirmation, namedChoice, normalize, readValue, stripAgentAddress, type turnInput } from "./rex.validation";

type Session = {
  id: string;
  userId: number;
  expires: number;
  draft?: RexDraft;
  field?: RexField;
  form?: Extract<RexStep, { kind: "form" }>;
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
  session.form = undefined;
  session.review = undefined;
  session.fields.clear();
  session.editing = undefined;
}

function publish(session: Session, reply: RexReply): RexTurn {
  const canGoBack = reply.canGoBack ?? Boolean(session.draft?.requestWizard
    && (session.field?.key === "terms" || (session.review && session.draft.requestWizard.step === "review")));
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
  const { choices, confirmation, attachment, canGoBack, form, formId, target } = previous;
  return publish(session, {
    text: includeReview && session.review ? `${reply.text}\n\n${session.review.text}` : reply.text,
    choices, confirmation, attachment, canGoBack, form, target,
    ...(form ? { formId: formId ?? previous.messageId } : {}),
  });
}

async function programGuideDetails(api: RexApis, topic: string | undefined, focus: GuideFocus, context: string) {
  if (topic !== "newRequest" && topic !== "programs") return undefined;
  try {
    const programs = await api.programs.getActive();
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

function prompt(field: RexField, invalid = false, notice?: string): RexReply {
  const choiceList = field.choices ?? [];
  const choices = choiceList.map((choice, index) => ({ id: `option-${index}`, label: choice.label }));
  if (field.optional) choices.push({ id: "skip", label: "تخطي" });
  const format = field.kind === "number" ? [
    field.integer ? "اكتب عددًا صحيحًا." : "اكتب رقمًا.",
    field.min !== undefined && field.max !== undefined ? `القيمة من ${field.min} إلى ${field.max}.` : "",
  ].filter(Boolean).join(" ") : field.kind === "date" ? "اكتب التاريخ بصيغة سنة-شهر-يوم." : "";
  const promptText = [
      notice,
      invalid ? "تحقّق من الإجابة لهذا الحقل." : "",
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
  };
}

function formReply(session: Session, form: Extract<RexStep, { kind: "form" }>, notice?: string): RexReply {
  const values = session.draft?.values ?? {};
  const errors = session.draft?.requestWizard?.errors ?? session.draft?.mosqueWizard?.errors ?? {};
  const fields = form.fields.map(field => ({ ...field, value: values[field.key], error: errors[field.key] }));
  const required = fields.filter(field => isRexFieldVisible(field, values) && (!field.optional || (field.key === "mosqueId"
    && form.requiredMosqueFor?.includes(String(values.program)))));
  const remaining = required.filter(field => field.value === undefined || field.value === "" || field.error);
  const text = [
    notice, form.text,
    remaining.length ? `الخانات المتبقية: ${remaining.map(field => field.label).join("، ")}.` : "اكتملت الخانات الإلزامية.",
    form.mode === "mosque" && fields.some(field => field.optional && field.error) ? "راجع الحقول الاختيارية التي أدخلتها وظهر فيها خطأ." : undefined,
  ].filter(Boolean).join("\n");
  return {
    text, canGoBack: form.mode === "details", target: form.target,
    form: { mode: form.mode, fields, requiredMosqueFor: form.requiredMosqueFor, attachment: rexAttachmentInfo },
  };
}

function present(session: Session, step: RexStep, formId?: string): RexTurn {
  session.field = undefined;
  session.form = undefined;
  session.review = undefined;
  if (step.kind === "reply") {
    clearDraft(session);
    return publish(session, step.reply);
  }
  if (step.kind === "form") {
    session.form = step;
    return publish(session, { ...formReply(session, step), formId });
  }
  if (step.kind === "field") {
    session.field = step.field;
    session.fields.set(step.field.key, step.field);
    return publish(session, { ...prompt(step.field), canGoBack: Boolean(session.draft?.requestWizard && step.field.key === "terms") });
  }
  const token = randomUUID();
  session.review = { token, text: step.text };
  return publish(session, {
    text: `${step.text}\n\nراجع البيانات. للتنفيذ اضغط «تأكيد» أو قل «أكّد التنفيذ».`,
    confirmation: token,
    canGoBack: session.draft?.requestWizard?.step === "review" || session.draft?.mosqueWizard?.step === "review",
  });
}

function applyFormAnswers(draft: RexDraft, fields: RexField[], answers: Record<string, RexValue>) {
  const wizard = (draft.requestWizard ?? draft.mosqueWizard)!;
  const errors = draft.mosqueWizard ? { ...wizard.errors } : {};
  for (const field of fields) {
    if (!isRexFieldVisible(field, draft.values)) {
      delete draft.values[field.key];
      delete errors[field.key];
      continue;
    }
    if (field.kind === "file" || !Object.hasOwn(answers, field.key)) continue;
    delete errors[field.key];
    const answer = answers[field.key];
    if (typeof answer === "string" && !answer.trim()) {
      draft.values[field.key] = "";
      continue;
    }
    let value: RexValue | undefined;
    if (field.kind === "location") {
      value = readMosqueMapPoint(answer) ? answer : undefined;
    } else if (field.choices) {
      value = field.choices.find(option => option.value === answer)?.value;
    } else if (draft.mosqueWizard && field.kind === "number") {
      const numeric = digits(String(answer)).replace(/[٫,،]/g, ".").trim();
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(numeric)) value = readValue(field, String(Number(numeric)));
    } else {
      value = readValue(field, String(answer));
    }
    if (value === undefined) {
      delete draft.values[field.key];
      errors[field.key] = field.kind === "location" ? "حدّد نقطة صالحة على الخريطة." : "تحقّق من قيمة هذا الحقل.";
    } else {
      draft.values[field.key] = value;
    }
  }
  wizard.errors = errors;
}

async function readMosqueFormText(form: Extract<RexStep, { kind: "form" }>, draft: RexDraft, text: string) {
  const fields = form.fields.filter(field => !field.optional && field.kind !== "location" && isRexFieldVisible(field, draft.values));
  const choices = fields.flatMap(field => {
    const match = field.choices?.find(choice => normalize(choice.label) === normalize(text));
    return match ? [[field.key, match.value] as const] : [];
  });
  if (choices.length === 1) return Object.fromEntries(choices);
  return extractFormAnswers(text, fields);
}

function attachFile(draft: RexDraft, key: string, input: NonNullable<z.infer<typeof turnInput>["attachment"]>) {
  const file = validateAttachment(input);
  if (!file) return "تحقّق من صيغة المرفق وحجمه.";
  let total = 0;
  sessions.forEach(current => current.draft?.attachments.forEach(item => { total += item.bytes.length; }));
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
    : /^(?:اتعهد|اتعهد بصحه البيانات|نعم اتعهد)$/.test(words);
}

export async function runRexTurn(ctx: TrpcContext & { user: NonNullable<TrpcContext["user"]> }, input: z.infer<typeof turnInput>) {
  const userId = ctx.user.id;
  limitRex(userId, "text");
  if (busy.has(userId)) throw new TRPCError({ code: "CONFLICT", message: "لحظة، ما زلت أعالج الرسالة السابقة." });
  busy.add(userId);
  let sending = false;
  let session = input.sessionId ? sessions.get(input.sessionId) : undefined;
  if (!session || session.userId !== userId || session.expires <= Date.now()) {
    const own = Array.from(sessions.values()).filter(item => item.userId === userId).sort((a, b) => a.expires - b.expires);
    if (own.length >= 12) sessions.delete(own[0].id);
    session = { id: randomUUID(), userId, expires: Date.now() + lifetime, speech: new Map(), fields: new Map(), recentMessages: [] };
    sessions.set(session.id, session);
  }
  try {
    if (input.sessionId && input.sessionId !== session.id && (!input.text || isConfirmation(input.text))) {
      return publish(session, { text: "انتهت صلاحية الخطوة السابقة. اكتب ما تبي تسويه عشان تتابع مع الوكيل سِراج في نفس المحادثة." });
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
    const decision = input.text && !/^(?:ارجع|رجوع|الخطوه السابقه|ارجع للخطوه السابقه)$/.test(words)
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
    const wizard = draft?.requestWizard;
    const mosqueWizard = draft?.mosqueWizard;
    const goBack = input.back || /^(?:ارجع|رجوع|الخطوه السابقه|ارجع للخطوه السابقه)$/.test(words);
    if (draft && mosqueWizard && session.review && (goBack || input.edit || /^(?:تعديل البيانات|عدل البيانات|تعديل)$/.test(words))) {
      mosqueWizard.step = "details";
      return present(session, await actionStep(api, ctx.user, draft));
    }
    if (draft && mosqueWizard && session.form?.mode === "mosque") {
      const form = session.form;
      if (input.answers && !input.back && !input.attachment) {
        applyFormAnswers(draft, form.fields, input.answers);
        mosqueWizard.step = "review";
        return present(session, await actionStep(api, ctx.user, draft));
      }
      const formId = session.last?.formId ?? session.last?.messageId;
      if (input.text) {
        const answers = await readMosqueFormText(form, draft, input.text);
        if (Object.keys(answers).length) {
          applyFormAnswers(draft, form.fields, answers);
          return present(session, await actionStep(api, ctx.user, draft), formId);
        }
      }
      return publish(session, { ...formReply(session, form, "أكمل البيانات في النموذج، واختر الموقع بالنقر على الخريطة."), formId });
    }
    if (draft && wizard && goBack) {
      if (session.form?.mode === "details") {
        if (input.answers) applyFormAnswers(draft, session.form.fields, input.answers);
        delete draft.values.terms;
      } else if (session.review && wizard.step === "review") {
        wizard.step = "details";
      } else if (session.field?.key === "terms") {
        wizard.step = "selection";
        delete draft.values.terms;
      } else {
        return session.last!;
      }
      return present(session, await actionStep(api, ctx.user, draft));
    }
    if (draft && wizard && session.form) {
      const form = session.form;
      let answers = input.answers;
      if (input.text) {
        const exact = Object.fromEntries(form.fields.flatMap(field => {
          const value = namedChoice(input.text!, field.choices?.map(option => ({ value: option.value, labels: [option.label, option.label.split(" – ")[0]] })) ?? []);
          return value === undefined ? [] : [[field.key, value]];
        }));
        answers = form.mode === "selection" && Object.keys(exact).length ? exact : await extractFormAnswers(input.text, form.fields);
      }
      if (answers && !Object.keys(answers).length && input.text) {
        const previous = session.last!;
        return publish(session, { ...formReply(session, form, "قل اسم الخانة وقيمتها، وتقدر تملي أكثر من خانة مع بعض."),
          formId: previous.formId ?? previous.messageId });
      }
      if (!answers && !input.attachment) {
        return publish(session, formReply(session, form, "أكمل الخانات في النموذج أو اختر الرجوع."));
      }
      const oldProgram = draft.values.program;
      const oldMosque = draft.values.mosqueId;
      if (answers) applyFormAnswers(draft, form.fields, answers);
      if (form.mode === "selection" && (oldProgram !== draft.values.program || oldMosque !== draft.values.mosqueId)) {
        for (const key of Object.keys(draft.values)) {
          if (key === "program" || key === "mosqueId") continue;
          delete draft.values[key];
        }
        draft.attachments.clear();
      }
      if (input.attachment) {
        const field = form.fields.find(item => item.kind === "file" && item.key === input.attachment?.fieldKey);
        if (!field) return publish(session, formReply(session, form, "اختر خانة المرفق في النموذج."));
        const problem = attachFile(draft, field.key, input.attachment);
        if (problem) wizard.errors[field.key] = problem;
        return present(session, await actionStep(api, ctx.user, draft));
      }
      wizard.step = form.mode === "selection" ? "details" : "review";
      return present(session, await actionStep(api, ctx.user, draft));
    }
    if (session.draft && session.review) {
      const current = session.review;
      if (input.edit || (input.text && /^(?:تعديل البيانات|عدل البيانات|تعديل)$/.test(normalize(input.text)))) {
        if (wizard?.step === "review") {
          wizard.step = "details";
          return present(session, await actionStep(api, ctx.user, session.draft));
        }
        const fields = Array.from(session.fields.values()).filter(field => field.key !== "terms" && field.key !== "pledge");
        if (!fields.length) return session.last!;
        session.editing = true;
        return present(session, { kind: "field", field: { key: "rex-edit-field", label: "أي حقل تريد تعديله؟",
          choices: fields.map(field => ({ label: field.label, value: field.key })) } });
      }
      if (input.confirmation !== current.token && !(input.text && isConfirmation(input.text))) return session.last!;
      const step = await actionStep(api, ctx.user, session.draft);
      if (step.kind !== "review" || step.text !== current.text) return present(session, step);
      clearDraft(session);
      sending = true;
      return publish(session, await step.execute());
    }
    if (input.confirmation) return publish(session, { text: "انتهت صلاحية التأكيد. ابدأ الإجراء من جديد." });
    if (session.draft && session.field) {
      const field = session.field;
      const text = input.text ?? "";
      if (input.attachment) {
        if (field.kind !== "file") return publish(session, prompt(field, true));
        const problem = attachFile(session.draft, field.key, input.attachment);
        if (problem) return publish(session, prompt(field, false, problem));
        session.editing = undefined;
        return present(session, await actionStep(api, ctx.user, session.draft));
      }
      const isConsent = field.key === "terms" || field.key === "pledge";
      const value = isConsent && !input.choice
        ? isExplicitConsent(field.key, text) ? true : undefined
        : readValue(field, text, input.choice);
      if (value === undefined) return publish(session, prompt(field, true));
      if (field.key === "rex-edit-field") {
        const chosen = session.fields.get(String(value));
        session.fields.delete(field.key);
        if (!chosen) return present(session, await actionStep(api, ctx.user, session.draft));
        return present(session, { kind: "field", field: chosen });
      }
      if (session.editing && session.draft.values[field.key] !== value) {
        const reset = ["program", "mosqueId", "mosque", "request", "profileField", "shipment", "season"].includes(field.key);
        if (reset) {
          let dependent = false;
          for (const key of Array.from(session.fields.keys())) {
            if (dependent) {
              delete session.draft.values[key];
              session.draft.attachments.delete(key);
              session.fields.delete(key);
            }
            if (key === field.key) dependent = true;
          }
        }
      }
      session.editing = undefined;
      if (field.kind === "file") session.draft.attachments.delete(field.key);
      session.draft.values[field.key] = value;
    } else if (decision?.mode === "action" || decision?.mode === "accept" || input.choice === "start-offer") {
      const offer = session.offer;
      session.offer = undefined;
      const accept = offer && (input.choice === "start-offer" || decision?.mode === "accept");
      const recognized = accept ? { intent: offer.intent, hint: undefined } : decision?.mode === "action" ? decision : undefined;
      if (!recognized) return publish(session, { text: "حدّد الإجراء اللي تبي تبدأه مع الوكيل سِراج." });
      const context = offer?.intent === recognized.intent ? [offer.context, input.text].filter(Boolean).join("\n") : input.text!;
      session.topic = conversationTitles[recognized.intent];
      session.draft = {
        ...recognized, hint: contextHint(recognized.intent, context) || recognized.hint, context,
        values: Object.create(null), attachments: new Map(),
        ...(input.formVersion === 1 && recognized.intent === "newRequest"
          ? { requestWizard: { step: "selection" as const, errors: Object.create(null) } } : {}),
        ...(input.mosqueFormVersion === 1 && recognized.intent === "newMosque"
          ? { mosqueWizard: { step: "details" as const, errors: Object.create(null) } } : {}),
      };
    }
    if (!session.draft) return publish(session, { text: "اكتب العملية التي تريد تنفيذها." });
    return present(session, await actionStep(api, ctx.user, session.draft));
  } catch (error) {
    if (error instanceof TRPCError && error.code === "CONFLICT" && !sending) throw error;
    if (sending) {
      const text = error instanceof TRPCError && ["BAD_REQUEST", "FORBIDDEN", "NOT_FOUND", "CONFLICT"].includes(error.code)
        ? "لم يُقبل الإجراء وفق شروط الخدمة الحالية. راجع حالة السجل في التطبيق قبل المحاولة مرة أخرى."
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
    if (session.form) return publish(session, formReply(session, session.form, "تعذّر التحقق من البيانات الآن. حاول مجددًا."));
    return publish(session, session.field
      ? prompt(session.field, false, "تعذّر التحقق من البيانات الآن. حاول مجددًا.")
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
