import { TRPCError } from "@trpc/server";
import { isIdentityQuestion, recognizeLocalAction } from "../actions/actions";
import { sirajIdentity, type Intent } from "../siraj-agent.contract";
import { findGuideTopic, type GuideFocus } from "./guide";
import { classifySirajTurn, type DialogueModelInput, type socialIntents } from "../providers/gemini-model";
import { isConfirmation, normalize, stripAgentAddress } from "../siraj-agent.validation";

type Social = typeof socialIntents[number];
type Decision =
  | { mode: "guide"; topic?: string; focus: GuideFocus }
  | { mode: "action"; intent: Intent; hint?: string }
  | { mode: "social"; social: Social }
  | { mode: "identity" | "accept" | "decline" | "answer" | "unsupported" }
  | { mode: "clarify"; modelFailure?: string };

const guidance = /(?:^| )(?:كيف|كيفيه|شلون|ازاي|وين|منوين|اين|فين|الخطوات|خطوات|الطريقه|طريقه|ارشاد|ترشدني|ارشدني|ارشادي|دلني|تدلني|علمني|اتعلم|فهمني|اشرح|اشرحلي|تشرحلي|شرح|وريني|توريني|وضحلي|توضحلي|ما اعرف استخدم|ما بعرف استخدم|لا اعرف كيف|استطيع)(?: |$)/;
const next = /^(?:طيب )?(?:وبعدها|وبعدين|وبعد ذلك|وبعد|الخطوه التاليه|وش اسوي بعدها|اكمل من وين|ما الخطوه التاليه)(?: |$)/;
const refusal = /^(?:لا|ما (?:ابي|بدي|اريد)|ارفض|مو قصدي|مش قصدي)(?: |$)/;

export const hasPrivateAccountData = (text: string) => /كلمه (?:المرور|السر)|باسورد|رمز التحقق|رقم الهويه|ايبان|password|otp|iban/.test(normalize(text));

function localSocial(text: string): Social | undefined {
  const trimmed = text.replace(/ (?:يا )?(?:الوكيل )?(?:عمار|سراج)$/, "");
  if (/^(?:(?:السلام عليكم|هلا|مرحبا) )?(?:كيفك|كيف حالك|كيف الحال|شلونك|شخبارك|وش اخبارك|عامل ايه|ازيك|اخبارك|كيف امورك)(?: اليوم)?$/.test(trimmed)) return "wellbeing";
  if (/^(?:مرحبا|السلام عليكم(?: ورحمه الله)?|اهلا(?: وسهلا)?|هلا(?: والله)?|اهلين|صباح الخير|مساء الخير|هاي|hi|hello)$/.test(trimmed)) return "greeting";
  if (/^(?:شكرا(?: لك| كثير| جزيلا)?|مشكور|يسلمو|تسلم|الله يعطيك العافيه|يعطيك العافيه|جزاك الله خير(?:ا)?)$/.test(trimmed)) return "thanks";
  if (/^(?:مع السلامه|الله معك|باي|في امان الله)$/.test(trimmed)) return "farewell";
  if (/^(?:تمام|وصلت|فهمت|تمام فهمت|واضح|الحين فهمت|حلو|ممتاز|اوكي)$/.test(trimmed)) return "acknowledgement";
}

export function socialReply(social: Social) {
  switch (social) {
    case "greeting": return `حيّاك الله! ${sirajIdentity} وش تحب أشرح لك في التطبيق؟`;
    case "wellbeing": return "بخير، الله يسعدك! كيف حالك أنت؟ إذا ودّك نراجع أي خطوة في منارة، أنا معك.";
    case "thanks": return "العفو، الله يعافيك! إذا احتجت أي خطوة ثانية، أنا معك.";
    case "farewell": return "في أمان الله، وحياك في أي وقت.";
    case "acknowledgement": return "تمام، وإذا حبيت تكمل من نفس الخطوة أنا معك.";
  }
}

function acceptsOffer(text: string, intent: Intent) {
  const response = text.replace(/^(?:نعم|ايه|ايوه|اجل|اي|اكيد|موافق)(?: |$)/, "");
  if (!response || /^(?:تفضل|يلا|ساعدني|ساعدني لو سمحت|ابدا|توكل|خلينا نبدا|(?:اريد|ابي|ابغي|بدي) مساعدتك|ساعدني في ذلك)$/.test(response)) return Boolean(text);
  if (["newRequest", "newMosque", "sedana", "mawasim"].includes(intent)) return /^(?:في |ل ?)?(?:اسم المسجد |مسجد |جامع |مصلي )\S/.test(response);
  return ["requests", "evaluation", "requestComment", "replyTicket"].includes(intent) && /^(?:رقم (?:الطلب|التذكره) |الطلب رقم |[a-z]+-?\d)/.test(response);
}

function guideFocus(text: string): GuideFocus {
  if (/(?:ما يطلع|ما ظهر|ما طلع|لا يظهر|مافي|ما فيه|مش طالع|معلق|غير متاح|ما قدرت|ما لقيت|ما اشوف)/.test(text)) return "blocked";
  if (next.test(text)) return "next";
  if (/(?:البيانات|الحقول|ايش اكتب|شو اكتب|شو بعبي|وش اعبي)(?: |$)/.test(text)) return "data";
  if (/(?:احفظ|ارسله|ارسلها|الحفظ|بعد ما اعبي|حفظ البيانات|تاكيد الارسال)(?: |$)/.test(text)) return "submission";
  if (/(?:^| )(?:وين|اين|فين|منوين) (?:الزر|الصفحه|الخانه|القسم|الاقي|اجد|احصل|اضغط|اروح)/.test(text)) return "navigation";
  return "all";
}

export async function interpretSiraj(input: DialogueModelInput): Promise<Decision> {
  const text = stripAgentAddress(normalize(input.text));
  if (isIdentityQuestion(input.text)) return { mode: "identity" };
  if (isConfirmation(input.text)) return { mode: input.activeDraft ? "answer" : "clarify" };
  if (input.activeDraft && /^(?:نعم|لا|ايه|ايوه|اجل)$/.test(text)) return { mode: "answer" };
  if (!text && /^(?:يا )?(?:الوكيل )?(?:عمار|سراج)$/.test(normalize(input.text))) return { mode: "social", social: "greeting" };
  const social = localSocial(text);
  if (social) return { mode: "social", social };

  const topic = findGuideTopic(input.text);
  const focus = guideFocus(text);
  const requestsDirectly = /(?:^| )(?:لي|بدالي|عني|نفذ|انت)(?: |$)/.test(text);
  const serviceRulesQuestion = (topic === "mawasim" || topic === "sedana")
    && /(?:^| )(?:شروط|الشروط|الاهليه|الاستحقاق|الضوابط|المتطلبات)(?: |$)/.test(text);
  const question = guidance.test(text) || serviceRulesQuestion || (Boolean(input.recentGuide) && focus !== "all")
    || (Boolean(input.awaitingGuideTopic && topic) && !requestsDirectly);
  const local = recognizeLocalAction(input.text);
  const privateData = hasPrivateAccountData(input.text);
  const negative = refusal.test(text);
  const continuesTopic = focus !== "all" || /(?:^| )(?:هذا الاجراء|هالشي|بهالطريقه|اللي قبل|هادا|هذي|اكملها|اسويها|اسويه|اضيفه|اضيفها|اسجله|اسجلها|عنه|عنها)(?: |$)/.test(text);

  if (!question) {
    if (input.pendingOffer && negative) return { mode: "decline" };
    if (input.pendingOffer && acceptsOffer(text, input.pendingOffer) && !negative) return { mode: "accept" };
    const looksLikeDraftAnswer = input.activeDraft && !negative && !local && !/(?:^| )(?:اقصد|قصدي|ما فهمت|مش فاهم|شو يعني|وش يعني|حاب افهم|بس افهم|ابي اعرف|اريد معرفه)(?: |$)/.test(text);
    if (looksLikeDraftAnswer) return { mode: "answer" };
    if (local && !negative && !input.activeDraft) return { mode: "action", ...local };
  }

  let modelFailure: string | undefined;
  const model = privateData ? undefined : await classifySirajTurn(input).catch((error: unknown) => {
    if (!(error instanceof TRPCError)) throw error;
    modelFailure = error.message;
    return undefined;
  });
  const localGuide = topic ?? (continuesTopic ? input.recentGuide ?? input.activeDraft?.intent : undefined);
  if (modelFailure && !(question && localGuide)) return { mode: "clarify", modelFailure };
  if (question || model?.mode === "guide") {
    // Text seeking instructions always stays on the read-only route, even if the provider returns an action.
    return {
      mode: "guide",
      topic: (model?.mode === "guide" ? model.topic : undefined) ?? localGuide,
      focus: focus !== "all" ? focus : model?.mode === "guide" ? model.focus ?? focus : focus,
    };
  }
  if (model?.mode === "identity") return { mode: "identity" };
  if (model?.mode === "social" && model.social) return { mode: "social", social: model.social };
  if (model?.mode === "decline" && input.pendingOffer) return { mode: "decline" };
  const evidence = model?.evidence && normalize(model.evidence);
  if (model && !negative && evidence && ` ${text} `.includes(` ${evidence} `)) {
    if (model.mode === "accept" && input.pendingOffer) return { mode: "accept" };
    if (model.mode === "action" && model.intent && !input.activeDraft) return { mode: "action", intent: model.intent };
  }
  if (input.activeDraft) return { mode: model?.mode === "answer" ? "answer" : "clarify" };
  return { mode: model?.mode === "unsupported" || (!topic && !input.recentGuide && !model) ? "unsupported" : "clarify" };
}
