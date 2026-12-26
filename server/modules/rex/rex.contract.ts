export const intents = {
  newRequest: "إنشاء طلب خدمة جديد أو طلب برنامج معين، بما فيه سدانة",
  newMosque: "إضافة أو تسجيل مسجد جديد",
  requests: "عرض طلباتي أو متابعة حالة طلب",
  requestComment: "إضافة تعليق على طلب خدمة من طلباتي",
  mosques: "عرض مساجدي أو معرفة حالة اعتماد مسجد",
  programs: "عرض البرامج والخدمات أو معرفة شروط برنامج",
  evaluation: "إرسال تقييم رضا المستفيد لطلب مكتمل",
  evaluations: "عرض التقييمات الميدانية",
  notifications: "عرض الإشعارات",
  readNotifications: "تحديد جميع الإشعارات كمقروءة",
  readNotification: "تحديد إشعار واحد كمقروء",
  profile: "عرض الملف الشخصي",
  editProfile: "تعديل الاسم أو الجوال أو المدينة في حسابي",
  password: "تغيير كلمة المرور أو إعداد التوقيع أو بيانات البنك",
  exception: "طلب استثناء للتقديم بسبب وجود طلب خدمة عادي قيد المعالجة",
  mawasim: "عرض مواسم وخدماته أو التقديم على طلب مواسم",
  mawasimException: "طلب استثناء في برنامج مواسم",
  sedana: "تأهيل أو طلب سدانة",
  shipments: "عرض شحنات وأوامر الإخراج المنتظرة للاستلام",
  receive: "تأكيد استلام أمر إخراج سدانة",
  rejectReceipt: "رفض استلام أمر إخراج سدانة",
  support: "الوصول إلى الدعم الفني أو تذاكر الدعم",
  newTicket: "فتح تذكرة دعم فني أو إرسال اقتراح",
  replyTicket: "إرسال رد على تذكرة دعم تخص المستفيد",
  unsupported: "استفسار خارج خدمات منارة أو عملية غير موجودة",
  identity: "سؤال عن اسم سراج أو هويته أو من يمثّل",
  help: "تحية أو سؤال عام عن خدمات سراج",
} as const;

export type Intent = keyof typeof intents;
export const sirajName = "الوكيل سِراج";
export const sirajIdentity = `أنا ${sirajName}، مساعدك الذكي في جمعية منارة.`;
export const conversationTitles: Partial<Record<Intent, string>> = {
  newRequest: "تقديم طلب خدمة", newMosque: "تسجيل مسجد", requests: "متابعة الطلبات", requestComment: "التعليق على طلب",
  mosques: "متابعة اعتماد المساجد", programs: "برامج وخدمات منارة", evaluation: "تقييم الخدمة", evaluations: "التقييمات الميدانية",
  notifications: "إشعاراتي", readNotifications: "تحديث الإشعارات", readNotification: "تحديث الإشعارات",
  profile: "الملف الشخصي", editProfile: "تحديث بيانات الحساب", password: "إعدادات الحساب", exception: "طلب استثناء",
  mawasim: "برنامج مواسم", mawasimException: "استثناء برنامج مواسم", sedana: "برنامج سدانة",
  shipments: "متابعة شحنات سدانة", receive: "تأكيد استلام شحنة", rejectReceipt: "رفض استلام شحنة",
  support: "الدعم الفني", newTicket: "تذكرة دعم فني", replyTicket: "الرد على تذكرة الدعم", identity: `التعرّف على ${sirajName}`,
};
export type RexTarget =
  | { name: "dashboard" | "requests" | "mosques" | "newMosque" | "evaluations" | "notifications" | "profile" | "support" | "mawasim" }
  | { name: "shipments" }
  | { name: "newRequest"; program?: string; mosqueId?: number }
  | { name: "requestDetails" | "requestEvaluation" | "mosqueDetails"; id: number };

export type RexChoice = { id: string; label: string };
export type RexReply = {
  text: string;
  promptText?: string;
  choices?: RexChoice[];
  confirmation?: string;
  drafting?: boolean;
  attachment?: { accept: string; maxBytes: number };
  target?: RexTarget;
  refresh?: boolean;
  userChanged?: boolean;
  form?: RexForm;
  formId?: string;
  canGoBack?: boolean;
  topic?: string;
};
export type RexTurn = RexReply & { sessionId: string; messageId: string };
export type RexValue = string | number | boolean;
export const mosqueFormSections = {
  basic: "البيانات الأساسية للمسجد",
  geography: "الموقع الجغرافي والعنوان",
  additional: "مصلى النساء والتفاصيل الإضافية",
} as const;
export type RexField = {
  key: string;
  label: string;
  kind?: "number" | "email" | "phone" | "boolean" | "date" | "file" | "location";
  section?: keyof typeof mosqueFormSections;
  visibleWhen?: { key: string; value: RexValue };
  multiline?: boolean;
  choices?: { value: RexValue; label: string }[];
  min?: number;
  max?: number;
  integer?: boolean;
  optional?: boolean;
  skipValue?: RexValue;
  question?: string;
};
export type RexFormMode = "selection" | "details" | "mosque";
export type RexForm = {
  mode: RexFormMode;
  fields: (RexField & { value?: RexValue; error?: string })[];
  requiredMosqueFor?: string[];
  attachment: NonNullable<RexReply["attachment"]>;
};
export const isRexFieldVisible = (field: RexField, values: Record<string, RexValue>) =>
  !field.visibleWhen || values[field.visibleWhen.key] === field.visibleWhen.value;
export type RexAttachment = { name: string; mimeType: string; bytes: Buffer };
export type RexDraft = {
  intent: Intent;
  hint?: string;
  context?: string;
  values: Record<string, RexValue>;
  attachments: Map<string, RexAttachment>;
  requestWizard?: { step: "selection" | "details" | "review"; errors: Record<string, string> };
  mosqueWizard?: { step: "details" | "review"; errors: Record<string, string> };
};
export type RexStep =
  | { kind: "field"; field: RexField }
  | { kind: "form"; mode: RexFormMode; text: string; fields: RexField[]; requiredMosqueFor?: string[]; target?: RexTarget }
  | { kind: "reply"; reply: RexReply }
  | { kind: "review"; text: string; execute: () => Promise<RexReply> };

export const yesNo = [{ value: "yes", label: "نعم" }, { value: "no", label: "لا" }];
export const booleanOptions = [{ value: true, label: "نعم" }, { value: false, label: "لا" }];
export const unsupportedReply = "أقدر أساعدك في خدمات منارة فقط، مثل طلبات الخدمة والمساجد ومواسم وسدانة والإشعارات والتقييمات.";
