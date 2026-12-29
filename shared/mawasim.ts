import { z } from "zod";

export const seasonalServices = {
  carpet: { label: "غسيل الفرش", unit: "م²", scale: 100 },
  water: { label: "سقيا الماء", unit: "كرتون", scale: 1 },
  maintenance: { label: "صيانة دورات المياه والكهرباء", unit: "مسجد", scale: 1 },
  audio: { label: "ضبط الصوتيات", unit: "مسجد", scale: 1 },
  fragrance: { label: "تعطير المسجد", unit: "مسجد", scale: 1 },
} as const;
export type SeasonalService = keyof typeof seasonalServices;
export const seasonalServiceIds = Object.keys(seasonalServices) as SeasonalService[];

export const SEASONAL_PRE_SUBMIT_NOTICE =
  "نؤكد على أن التسجيل الحالي لحصر الاحتياج فقط، وسيتم التواصل معكم بعد اكتمال الدعم واكتمال الشروط والمعايير.";
export const SEASONAL_SUBMISSION_NOTICE =
  "تم تسجيل طلبكم ونؤكد على أن التسجيل الحالي لحصر الاحتياج فقط وسيتم التواصل معكم بعد اكتمال الدعم واكتمال الشروط والمعايير";
export const SEASONAL_PLEDGE = "أتعهد بصحة البيانات والالتزام بالإجراءات والتصاريح بالتنسيق مع الجمعية.";

export const MAWASIM_NOTIFICATION_RELATED_TYPE = "mawasim_request";
export const MAWASIM_APPROVAL_TRIGGER = "beneficiary_mawasim_request_approved";
export const MAWASIM_APPROVAL_REVOKED_TRIGGER = "beneficiary_mawasim_request_approval_revoked";
export const MAWASIM_SCHEDULE_TRIGGER = "beneficiary_mawasim_request_scheduled";
export const MAWASIM_RESCHEDULE_TRIGGER = "beneficiary_mawasim_request_rescheduled";
export const MAWASIM_RESCHEDULE_TEMPLATE = "تم تعديل موعد تنفيذ طلب برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد}. الموعد الجديد: {الموعد_الجديد}.";

export function mawasimNotificationFallback(trigger: string): string | undefined {
  if (trigger === MAWASIM_APPROVAL_REVOKED_TRIGGER) return MAWASIM_APPROVAL_TRIGGER;
  if (trigger === MAWASIM_RESCHEDULE_TRIGGER) return MAWASIM_SCHEDULE_TRIGGER;
}
export const MAWASIM_APPROVAL_NOTIFICATION_TEMPLATE =
  "يسرنا إبلاغك باعتماد خدمات طلب برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد}. الخدمات المعتمدة: {الخدمات_المعتمدة}. {تفاصيل_الجدولة}\nالملاحظات: {السبب}";
export const MAWASIM_APPROVAL_REVOKED_TEMPLATE =
  "تم إلغاء اعتماد خدمات طلب برنامج مواسم رقم #{رقم_الطلب} لمسجد {اسم_المسجد} وإعادته للمراجعة. سيصلك إشعار عند اعتماد الخدمات مجدداً.";

const SEASONAL_SERVICE_LIMIT_LABELS: Partial<Record<SeasonalService, string>> = {
  carpet: "الكمية المسموحة للمسجد",
  water: "كمية كراتين المياه المتاحة",
  audio: "الكمية المسموحة للمسجد",
  fragrance: "الكمية المسموحة للمسجد",
};

export function seasonalServiceLimitLabel(service: SeasonalService): string | null {
  if (service === "maintenance") return null;
  return SEASONAL_SERVICE_LIMIT_LABELS[service] ?? "الكمية المسموحة للمسجد";
}
export const seasonalRequestStatuses = ["submitted", "approved", "scheduled", "completed", "rejected"] as const;
export const seasonalStatusLabels: Record<typeof seasonalRequestStatuses[number], string> = {
  submitted: "قيد المراجعة",
  approved: "معتمد",
  scheduled: "مجدول",
  completed: "مغلق ومنفّذ",
  rejected: "معتذر عنه",
};

export const seasonalTimeSlotIds = [
  "morning_early",
  "morning_late",
  "afternoon",
  "evening",
  "custom",
] as const;
export type SeasonalTimeSlot = (typeof seasonalTimeSlotIds)[number];

export const seasonalTimeSlotLabels: Record<SeasonalTimeSlot, string> = {
  morning_early: "الفترة الصباحية الأولى (7:00 ص - 10:00 ص)",
  morning_late: "الفترة الصباحية الثانية (10:00 ص - 1:00 م)",
  afternoon: "فترة الظهيرة والعصر (1:00 م - 4:00 م)",
  evening: "الفترة المسائية (4:00 م - 8:00 م)",
  custom: "فترة مخصصة",
};

const seasonalTimeSlotHours = {
  morning_early: ["07:00", "10:00"], morning_late: ["10:00", "13:00"],
  afternoon: ["13:00", "16:00"], evening: ["16:00", "20:00"],
} as const;

export function getSeasonalWorkOrderHours(order: Pick<SeasonalWorkOrder, "timeSlot" | "customTimeFrom" | "customTimeTo">) {
  return order.timeSlot === "custom"
    ? [order.customTimeFrom?.trim().replace(/^(\d):/, "0$1:") || "", order.customTimeTo?.trim().replace(/^(\d):/, "0$1:") || ""] as const
    : seasonalTimeSlotHours[order.timeSlot];
}

export function hasLegacySeasonalAppointment(request: { status: string; scheduledFor?: string | null; workOrders?: ReadonlyArray<SeasonalWorkOrder> | null }) {
  return Boolean(request.scheduledFor) && (request.workOrders?.length ?? 0) === 0 &&
    ["scheduled", "approved", "completed"].includes(request.status);
}

function formatTime24ToArabic12(timeStr: string): string {
  const trimmed = timeStr.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return trimmed;
  const h24 = Number(match[1]);
  const mins = match[2];
  if (Number.isNaN(h24) || h24 < 0 || h24 > 23) return trimmed;
  const period = h24 >= 12 ? "م" : "ص";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${mins} ${period}`;
}

export function formatSeasonalTimeSlot(
  slot?: SeasonalTimeSlot | null,
  customFrom?: string | null,
  customTo?: string | null,
): string {
  if (!slot) return "—";
  if (slot === "custom") {
    const from = customFrom?.trim();
    const to = customTo?.trim();
    if (from && to) return `من ${formatTime24ToArabic12(from)} إلى ${formatTime24ToArabic12(to)}`;
    if (from) return `الساعة ${formatTime24ToArabic12(from)}`;
    return seasonalTimeSlotLabels.custom;
  }
  return seasonalTimeSlotLabels[slot] ?? slot;
}

export * from "./mawasimPermissions";

export function mayApplyForSeason(user: { role: string; status: string; requesterType: string | null }, ownsMosque: boolean, delegated: boolean) {
  return user.role === "service_requester" && user.status === "active" &&
    (delegated || (ownsMosque && ["imam", "muezzin", "إمام", "مؤذن"].includes(user.requesterType ?? "")));
}

export const SEASONAL_MAX_REQUEST_QUANTITY = 100_000_000;
const quantity = z.number().int().min(0).max(SEASONAL_MAX_REQUEST_QUANTITY);
export const seasonalQuantitiesSchema = z.partialRecord(z.enum(seasonalServiceIds), quantity);
export type SeasonalQuantities = z.infer<typeof seasonalQuantitiesSchema>;
const serviceLimits = z.object({
  enabled: z.boolean(),
  capacity: quantity,
  perMosqueLimit: quantity,
  budgetHalalas: z.number().int().min(0).max(100_000_000_000),
  unitPriceHalalas: z.number().int().min(0).max(100_000_000),
});
export const seasonalSettingsSchema = z.object({
  services: z.record(z.enum(seasonalServiceIds), serviceLimits),
  largeMosqueWorshippers: z.number().int().min(0).max(100_000),
  largeMosqueWaterLimit: quantity,
}).superRefine((settings, ctx) => {
  for (const key of seasonalServiceIds) {
    const service = settings.services[key];
    if (service.budgetHalalas > 0 && service.unitPriceHalalas === 0) {
      ctx.addIssue({ code: "custom", path: ["services", key, "unitPriceHalalas"], message: "أدخل تكلفة الوحدة عند تحديد ميزانية." });
    }
    if (service.enabled && seasonalCapacity(key, service) === 0) {
      ctx.addIssue({ code: "custom", path: ["services", key, "capacity"], message: "حدد سعة موجبة للخدمة المفعّلة." });
    }
  }
});
export type SeasonalSettings = z.infer<typeof seasonalSettingsSchema>;
export function unpricedSeasonalServices(settings: SeasonalSettings) {
  return seasonalServiceIds.filter(service => !(settings.services[service]?.unitPriceHalalas > 0));
}

export function defaultSeasonalSettings(): SeasonalSettings {
  return {
    services: Object.fromEntries(seasonalServiceIds.map(key => [key, {
      enabled: false, capacity: 0, perMosqueLimit: 0, budgetHalalas: 0, unitPriceHalalas: 0,
    }])) as SeasonalSettings["services"],
    largeMosqueWorshippers: 0,
    largeMosqueWaterLimit: 0,
  };
}

export function seasonalCapacity(service: SeasonalService, limits: SeasonalSettings["services"][SeasonalService]) {
  const funded = limits.budgetHalalas > 0 && limits.unitPriceHalalas > 0
    ? Math.floor(limits.budgetHalalas * seasonalServices[service].scale / limits.unitPriceHalalas)
    : Number.POSITIVE_INFINITY;
  if (limits.capacity === 0 && !Number.isFinite(funded)) return 0;
  return Math.min(limits.capacity || funded, funded, 100_000_000);
}

export type SeasonalRequestLimits = Pick<SeasonalSettings, "largeMosqueWorshippers" | "largeMosqueWaterLimit"> & {
  services: Record<SeasonalService, Pick<SeasonalSettings["services"][SeasonalService], "enabled" | "perMosqueLimit">>;
};

export function seasonalMosqueLimit(service: SeasonalService, settings: SeasonalRequestLimits, worshippers: number) {
  if (service === "water" && settings.largeMosqueWorshippers > 0 &&
      settings.largeMosqueWaterLimit > 0 && worshippers >= settings.largeMosqueWorshippers) {
    return settings.largeMosqueWaterLimit;
  }
  return settings.services[service].perMosqueLimit || (seasonalServices[service].unit === "مسجد" ? 1 : Number.POSITIVE_INFINITY);
}

export const prayerMeasurementsSchema = z.object({
  lengthCm: z.number().int().min(1).max(100_000),
  widthCm: z.number().int().min(1).max(100_000),
});

export function carpetArea(men: z.infer<typeof prayerMeasurementsSchema>, women?: z.infer<typeof prayerMeasurementsSchema> | null) {
  return Math.round((men.lengthCm * men.widthCm + (women ? women.lengthCm * women.widthCm : 0)) / 100);
}

export const seasonalMosqueSnapshotSchema = z.object({
  city: z.string().trim().min(1).max(100),
  district: z.string().trim().min(1).max(100),
  address: z.string().trim().min(1).max(500),
  worshippers: z.number().int().min(1).max(100_000),
  men: prayerMeasurementsSchema.nullable().default(null),
  women: prayerMeasurementsSchema.nullable().default(null),
});
export type SeasonalMosqueSnapshot = z.infer<typeof seasonalMosqueSnapshotSchema>;

type SeasonalMosqueProfile = {
  city: string | null;
  district: string | null;
  address: string | null;
  capacity: number | null;
  area?: string | number | null;
  hasPrayerHall?: boolean | null;
  menLengthCm?: number | null;
  menWidthCm?: number | null;
  womenLengthCm?: number | null;
  womenWidthCm?: number | null;
};

type SeasonalMosqueProfileUpdates = {
  [Field in keyof SeasonalMosqueProfile]?: Field extends "area" ? string : NonNullable<SeasonalMosqueProfile[Field]>;
};

export function getSeasonalMosqueProfileUpdates(
  mosque: SeasonalMosqueProfile,
  snapshot: SeasonalMosqueSnapshot,
  carpetRequested: boolean,
): SeasonalMosqueProfileUpdates {
  const updates: SeasonalMosqueProfileUpdates = {};
  for (const key of ["city", "district", "address"] as const) {
    const value = snapshot[key].trim();
    if (value !== (mosque[key] ?? "").trim()) updates[key] = value;
  }
  if (snapshot.worshippers !== mosque.capacity) updates.capacity = snapshot.worshippers;

  if (carpetRequested && snapshot.men) {
    const { lengthCm, widthCm } = snapshot.men;
    const lengthChanged = lengthCm !== mosque.menLengthCm;
    const widthChanged = widthCm !== mosque.menWidthCm;
    if (lengthChanged) updates.menLengthCm = lengthCm;
    if (widthChanged) updates.menWidthCm = widthCm;
    if (lengthChanged || widthChanged || !mosque.area) {
      const area = ((lengthCm * widthCm) / 10_000).toFixed(2);
      if (!mosque.area || Number(mosque.area) !== Number(area)) updates.area = area;
    }
  }
  if (carpetRequested && snapshot.women) {
    if (!mosque.hasPrayerHall) updates.hasPrayerHall = true;
    if (snapshot.women.lengthCm !== mosque.womenLengthCm) updates.womenLengthCm = snapshot.women.lengthCm;
    if (snapshot.women.widthCm !== mosque.womenWidthCm) updates.womenWidthCm = snapshot.women.widthCm;
  }
  return updates;
}

export const seasonalExecutionSchema = z.object({
  men: prayerMeasurementsSchema.nullable().optional(),
  women: prayerMeasurementsSchema.nullable().optional(),
  performed: seasonalQuantitiesSchema,
  notes: z.string().trim().max(2000),
}).refine(result => {
  if (!result.men) return true;
  return (result.performed.carpet ?? 0) <= carpetArea(result.men, result.women ?? null);
}, {
  path: ["performed", "carpet"], message: "المساحة المغسولة تتجاوز المساحة المقاسة.",
});
export type SeasonalExecution = z.infer<typeof seasonalExecutionSchema>;

export function summarizeSeasonalCapacity(
  settings: SeasonalSettings,
  requests: {
    status: string; requested: SeasonalQuantities; approved: SeasonalQuantities | null;
    execution: SeasonalExecution | null; workOrders?: readonly SeasonalWorkOrder[] | null;
  }[],
) {
  const activeRequests = requests.filter(request => request.status !== "rejected")
    .map(request => ({ ...request, actual: getSeasonalPerformedQuantities(request) }));
  return seasonalServiceIds.map(service => {
    const limit = seasonalCapacity(service, settings.services[service]);
    let requested = 0;
    let approved = 0;
    let performed = 0;
    let reserved = 0;
    for (const request of activeRequests) {
      const actual = request.actual[service];
      requested += request.requested[service] ?? 0;
      approved += request.approved?.[service] ?? 0;
      performed += actual ?? 0;
      reserved += actual ?? (request.status === "completed" ? 0 : request.approved?.[service] ?? 0);
    }
    return { service, limit, requested, approved, performed, reserved, available: Math.max(0, limit - reserved) };
  });
}

export function isSeasonalCapacityExhausted(
  settings: SeasonalRequestLimits,
  capacity: { service: SeasonalService; available: number }[],
) {
  const enabledServices = seasonalServiceIds.filter(service => settings.services[service].enabled);
  return enabledServices.length > 0 &&
    enabledServices.every(service => capacity.some(row => row.service === service && row.available === 0));
}

export function isActiveSeasonalRequestStatus(status: string): boolean {
  return status !== "completed" && status !== "rejected";
}

export interface MawasimActiveRequestSummary {
  id: number;
  status: string;
  createdAt: Date | string;
  mosqueName?: string | null;
  seasonTitle?: string | null;
}

export interface MawasimExceptionSummary {
  id: number;
  activeRequestId?: number | null;
  consumedByRequestId?: number | null;
  status: string;
  reason?: string;
  createdAt: Date | string;
  reviewedAt?: Date | string | null;
}

/**
 * Evaluates whether a service_requester is blocked from submitting a new Mawasim request
 * due to an active seasonal request, strictly isolated from regular service requests/exceptions.
 */
export function evaluateMawasimExceptionState<
  TReq extends MawasimActiveRequestSummary,
  TExc extends MawasimExceptionSummary,
>(
  activeRequest: TReq | null | undefined,
  latestException: TExc | null | undefined,
) {
  if (!activeRequest || !isActiveSeasonalRequestStatus(activeRequest.status)) {
    return {
      isBlocked: false,
      activeRequest: null,
      exceptionForCycle: null as TExc | null,
    };
  }

  const activeTime = new Date(activeRequest.createdAt).getTime();
  const isForCurrentCycle = Boolean(
    latestException &&
    !latestException.consumedByRequestId &&
    (latestException.activeRequestId
      ? latestException.activeRequestId === activeRequest.id
      : new Date(latestException.createdAt).getTime() >= activeTime),
  );
  const exceptionForCycle = isForCurrentCycle && latestException ? latestException : null;

  return {
    isBlocked: exceptionForCycle?.status !== "approved",
    activeRequest,
    exceptionForCycle,
  };
}

export type SeasonalRequestSort =
  | "newest"
  | "governorate_asc"
  | "governorate_desc"
  | "city_asc"
  | "city_desc";

export interface SeasonalFilterableRequest {
  id: number;
  mosqueName: string;
  linkedMosqueName?: string | null;
  requestName?: string | null;
  title?: string | null;
  specialRequest?: string | null;
  governorate: string | null;
  mosqueCity: string | null;
  status: string;
  snapshot: {
    city?: string | null;
    district?: string | null;
    address?: string | null;
  };
}

const ARABIC_INDIC_DIGITS_OFFSET = 0x0660 - 48;
const EASTERN_ARABIC_DIGITS_OFFSET = 0x06f0 - 48;

export function normalizeSeasonalSearchText(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .toString()
    .replace(/[\u0660-\u0669]/g, ch => String.fromCharCode(ch.charCodeAt(0) - ARABIC_INDIC_DIGITS_OFFSET))
    .replace(/[\u06F0-\u06F9]/g, ch => String.fromCharCode(ch.charCodeAt(0) - EASTERN_ARABIC_DIGITS_OFFSET))
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/[أإآء]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىي]/g, "ي")
    .replace(/ـ/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSeasonalReviewStatus(status: string): "submitted" | "scheduled" | "approved" | "completed" | "rejected" {
  return status as "submitted" | "scheduled" | "approved" | "completed" | "rejected";
}

const SEASONAL_REQUESTER_TYPE_LABELS: Record<string, string> = {
  imam: "إمام",
  muezzin: "مؤذن",
  donor: "متبرع",
  board_member: "عضو مجلس إدارة",
  committee_member: "عضو لجنة",
  volunteer: "متطوع",
  other: "أخرى",
};

export function formatSeasonalRequesterType(type: string | null | undefined): string | null {
  const trimmed = type?.trim();
  if (!trimmed) return null;
  return SEASONAL_REQUESTER_TYPE_LABELS[trimmed] ?? trimmed;
}

export function getSeasonalGovernorate(request: Pick<SeasonalFilterableRequest, "governorate">): string {
  return request.governorate?.trim() || "";
}

export function getSeasonalCity(request: Pick<SeasonalFilterableRequest, "snapshot" | "mosqueCity">): string {
  return request.snapshot.city?.trim() || request.mosqueCity?.trim() || "";
}

function compareTextEmptyLast(a: string, b: string, dir: 1 | -1): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b, "ar") * dir;
}

export function filterAndSortSeasonalRequests<T extends SeasonalFilterableRequest>(
  list: ReadonlyArray<T>,
  options: {
    statusFilter: "all" | "submitted" | "scheduled" | "approved" | "completed" | "rejected";
    governorateFilter: string;
    cityFilter: string;
    searchQuery: string;
    sortBy: SeasonalRequestSort;
  },
): T[] {
  const normalizedTerm = normalizeSeasonalSearchText(options.searchQuery);
  const requestNumber = /^#\s*(\d+)$/.exec(normalizedTerm)?.[1];
  const queryWords = requestNumber ? [] : normalizedTerm.split(/\s+/).filter(Boolean);
  const filtered = list.filter(row => {
    if (options.statusFilter !== "all" && normalizeSeasonalReviewStatus(row.status) !== options.statusFilter) {
      return false;
    }
    const gov = getSeasonalGovernorate(row);
    const city = getSeasonalCity(row);
    if (options.governorateFilter !== "all" && gov !== options.governorateFilter) return false;
    if (options.cityFilter !== "all" && city !== options.cityFilter) return false;
    if (requestNumber) return String(row.id) === requestNumber;
    if (queryWords.length > 0) {
      const hay = normalizeSeasonalSearchText([
        row.id,
        row.requestName,
        row.title,
        row.specialRequest,
        row.mosqueName,
        row.linkedMosqueName,
        gov,
        city,
      ].filter(v => v !== null && v !== undefined && v !== "").join(" "));
      if (!queryWords.every(word => hay.includes(word))) return false;
    }
    return true;
  });

  if (options.sortBy === "newest") return filtered;
  const dir: 1 | -1 = options.sortBy.endsWith("_desc") ? -1 : 1;
  const primaryGov = options.sortBy.startsWith("governorate_");

  return [...filtered].sort((a, b) => {
    const first = primaryGov
      ? compareTextEmptyLast(getSeasonalGovernorate(a), getSeasonalGovernorate(b), dir)
      : compareTextEmptyLast(getSeasonalCity(a), getSeasonalCity(b), dir);
    if (first !== 0) return first;
    const second = primaryGov
      ? compareTextEmptyLast(getSeasonalCity(a), getSeasonalCity(b), dir)
      : compareTextEmptyLast(getSeasonalGovernorate(a), getSeasonalGovernorate(b), dir);
    if (second !== 0) return second;
    return b.id - a.id;
  });
}

export function summarizeSeasonalByGovernorateCity(
  rows: ReadonlyArray<Pick<SeasonalFilterableRequest, "governorate" | "mosqueCity" | "snapshot">>,
) {
  const map = new Map<string, number>();
  for (const row of rows) {
    const location = [getSeasonalGovernorate(row), getSeasonalCity(row)].filter(Boolean).join(" · ");
    if (!location) continue;
    map.set(location, (map.get(location) ?? 0) + 1);
  }
  return Array.from(map, ([name, value]) => ({ name, value })).sort(
    (a, b) => b.value - a.value || a.name.localeCompare(b.name, "ar"),
  );
}

export const seasonalExtraServiceCategoryIds = [
  "audio",
  "carpet",
  "water",
  "maintenance",
  "fragrance",
  "other",
] as const;

export type SeasonalExtraServiceCategory = (typeof seasonalExtraServiceCategoryIds)[number];

export const seasonalExtraServiceCategoryLabels: Record<SeasonalExtraServiceCategory, string> = {
  audio: "ضبط الصوتيات / صوتيات",
  carpet: "غسيل أو تأمين الفرش",
  water: "سقيا الماء",
  maintenance: "صيانة دورات المياه والكهرباء",
  fragrance: "تعطير المسجد",
  other: "خدمة أخرى",
};

export const seasonalExtraServiceItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  category: z.enum(seasonalExtraServiceCategoryIds),
  title: z.string().trim().min(2, "أدخل وصف أو اسم الخدمة الإضافية.").max(160),
  quantity: z.number().positive("أدخل كمية موجبة.").max(100_000),
  unit: z.string().trim().min(1, "أدخل وحدة القياس.").max(40),
  costHalalas: z.number().int().min(0, "المصرف لا يمكن أن يكون سالباً.").max(100_000_000),
  notes: z.string().trim().max(500).optional(),
});

export const seasonalExtraServicesSchema = z.array(seasonalExtraServiceItemSchema).max(20);

export type SeasonalExtraServiceItem = z.infer<typeof seasonalExtraServiceItemSchema>;

export function getAvailableSeasonalExtraCategories(request: {
  requested: SeasonalQuantities;
  approved?: SeasonalQuantities | null;
  extraServices?: ReadonlyArray<SeasonalExtraServiceItem> | null;
  serviceApprovals?: SeasonalServiceApprovals | null;
}): SeasonalService[] {
  const extraCategories = new Set((request.extraServices ?? []).map(item => item.category));
  return seasonalServiceIds.filter(service =>
    (request.requested[service] ?? 0) <= 0 &&
    (request.approved?.[service] ?? 0) <= 0 &&
    !request.serviceApprovals?.services?.[service] &&
    !extraCategories.has(service),
  );
}

export function mergeSeasonalExtraServices(
  existing: ReadonlyArray<SeasonalExtraServiceItem> | null | undefined,
  incoming: ReadonlyArray<SeasonalExtraServiceItem> | null | undefined,
): SeasonalExtraServiceItem[] {
  const merged = new Map<string, SeasonalExtraServiceItem>();
  for (const item of existing ?? []) {
    merged.set(item.id, item);
  }
  for (const item of incoming ?? []) {
    merged.set(item.id, item);
  }
  return Array.from(merged.values());
}

export interface SeasonalExtraExpenseEntry extends SeasonalExtraServiceItem {
  requestId: number;
  mosqueName: string;
  requestStatus: string;
  scheduledFor?: string | null;
  createdAt?: Date | string | null;
}

export interface SeasonalExtraExpensesSummary {
  totalHalalas: number;
  approvedHalalas: number;
  pendingHalalas: number;
  items: SeasonalExtraExpenseEntry[];
}

export function formatHalalasToSar(halalas: number): string {
  return (halalas / 100).toLocaleString("ar-SA", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function summarizeSeasonalExtraExpenses(
  rows: ReadonlyArray<{
    id: number;
    mosqueName: string;
    status: string;
    scheduledFor?: string | null;
    createdAt?: Date | string | null;
    extraServices?: ReadonlyArray<SeasonalExtraServiceItem> | null;
    workOrders?: ReadonlyArray<SeasonalWorkOrder> | null;
  }>,
): SeasonalExtraExpensesSummary {
  let totalHalalas = 0;
  let approvedHalalas = 0;
  let pendingHalalas = 0;
  const items: SeasonalExtraExpenseEntry[] = [];

  for (const row of rows) {
    if (row.status === "rejected") continue;
    const extras = row.extraServices;
    if (!Array.isArray(extras) || extras.length === 0) continue;
    const performedExtras = getSeasonalPerformedExtras(row.workOrders);
    const isApproved = row.status === "approved" || row.status === "completed";
    for (const item of extras) {
      const cost = Math.max(0, Math.round(Number(item.costHalalas) || 0));
      totalHalalas += cost;
      if (isApproved) {
        approvedHalalas += cost;
      } else {
        pendingHalalas += cost;
      }
      items.push({
        ...item,
        quantity: performedExtras.get(item.id) ?? item.quantity,
        costHalalas: cost,
        requestId: row.id,
        mosqueName: row.mosqueName,
        requestStatus: row.status,
        scheduledFor: row.scheduledFor ?? null,
        createdAt: row.createdAt ?? null,
      });
    }
  }

  return {
    totalHalalas,
    approvedHalalas,
    pendingHalalas,
    items,
  };
}

// ============================================================================
// 1. تجزئة الاعتماد (الاعتماد الجزئي لكل خدمة داخل الطلب)
// ============================================================================

export const seasonalServiceApprovalEntrySchema = z.object({
  status: z.enum(["pending", "approved", "rejected"]),
  approvedAmount: z.number().int().min(0).max(100_000_000).optional(),
  approvedAt: z.string().optional(),
  approvedBy: z.number().int().positive().nullable().optional(),
  approvedByName: z.string().max(160).nullable().optional(),
  note: z.string().trim().max(1000).optional(),
});
export type SeasonalServiceApprovalEntry = z.infer<typeof seasonalServiceApprovalEntrySchema>;

export const seasonalServiceApprovalsSchema = z.object({
  services: z.partialRecord(z.enum(seasonalServiceIds), seasonalServiceApprovalEntrySchema).optional(),
  extraServices: z.record(z.string(), seasonalServiceApprovalEntrySchema).optional(),
});
export type SeasonalServiceApprovals = z.infer<typeof seasonalServiceApprovalsSchema>;

export function getServiceApprovalStatus(
  request: {
    status: string;
    requested: SeasonalQuantities;
    approved?: SeasonalQuantities | null;
    serviceApprovals?: SeasonalServiceApprovals | null;
  },
  service: SeasonalService,
): "pending" | "approved" | "rejected" {
  const explicit = request.serviceApprovals?.services?.[service]?.status;
  if (explicit) return explicit;
  if (request.status === "rejected") return "rejected";
  if ((request.approved?.[service] ?? 0) > 0) return "approved";
  // للطلبات القديمة المعتمدة قبل إضافة التجزئة: إذا تم اعتماد الطلب بالكامل ولم تكن الخدمة معتمدة
  return "pending";
}

export function getExtraServiceApprovalStatus(
  request: {
    status: string;
    extraServices?: ReadonlyArray<SeasonalExtraServiceItem> | null;
    serviceApprovals?: SeasonalServiceApprovals | null;
  },
  extraId: string,
): "pending" | "approved" | "rejected" {
  const explicit = request.serviceApprovals?.extraServices?.[extraId]?.status;
  if (explicit) return explicit;
  if (request.status === "rejected") return "rejected";
  if (request.status === "approved" || request.status === "completed") return "approved";
  return "pending";
}

export function getPendingApprovalSummary(request: {
  status: string;
  requested: SeasonalQuantities;
  approved?: SeasonalQuantities | null;
  extraServices?: ReadonlyArray<SeasonalExtraServiceItem> | null;
  serviceApprovals?: SeasonalServiceApprovals | null;
}) {
  if (request.status === "rejected" || request.status === "completed") {
    return { pendingServices: [] as SeasonalService[], pendingExtras: [] as SeasonalExtraServiceItem[], hasPending: false };
  }
  const pendingServices = seasonalServiceIds.filter(service => {
    const reqAmt = request.requested[service] ?? 0;
    if (reqAmt <= 0) return false;
    return getServiceApprovalStatus(request, service) === "pending";
  });
  const pendingExtras = (request.extraServices ?? []).filter(
    extra => getExtraServiceApprovalStatus(request, extra.id) === "pending",
  );
  return {
    pendingServices,
    pendingExtras,
    hasPending: pendingServices.length > 0 || pendingExtras.length > 0,
  };
}

export function getApprovedServicesSummary(request: {
  status: string;
  requested: SeasonalQuantities;
  approved?: SeasonalQuantities | null;
  extraServices?: ReadonlyArray<SeasonalExtraServiceItem> | null;
  serviceApprovals?: SeasonalServiceApprovals | null;
}) {
  const approvedServices = seasonalServiceIds.filter(service => (request.approved?.[service] ?? 0) > 0);
  const approvedExtras = (request.extraServices ?? []).filter(
    extra => getExtraServiceApprovalStatus(request, extra.id) === "approved",
  );
  return {
    approvedServices,
    approvedExtras,
    hasApproved: approvedServices.length > 0 || approvedExtras.length > 0,
  };
}

export function canRevokeSeasonalApproval(request: Parameters<typeof getApprovedServicesSummary>[0] & {
  execution?: SeasonalExecution | null;
  workOrders?: ReadonlyArray<SeasonalWorkOrder> | null;
}): boolean {
  return (request.status === "approved" || request.status === "scheduled") &&
    getApprovedServicesSummary(request).hasApproved &&
    !request.execution &&
    (request.workOrders?.length ?? 0) === 0;
}

// ============================================================================
// 2. أوامر العمل وتفكيك المهام والجدولة بالفترات الزمنية
// 3. تقرير الإغلاق الفعلي والربط مع أمر الصرف
// ============================================================================

export const seasonalClosureUnitPriceSchema = z.number().min(0).max(100_000_000);

export const seasonalClosureItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  kind: z.enum(["standard", "extra"]),
  service: z.enum(seasonalServiceIds).optional(),
  extraServiceId: z.string().trim().max(64).optional(),
  label: z.string().trim().min(1).max(200),
  unit: z.string().trim().min(1).max(40),
  approvedQuantity: z.number().min(0).max(100_000_000),
  actualQuantity: z.number().min(0).max(100_000_000),
  delivered: z.boolean().default(true),
  defaultUnitPriceSar: z.number().min(0).max(100_000_000).default(0),
  unitPriceSar: seasonalClosureUnitPriceSchema.default(0),
  actualAmountSar: z.number().min(0).max(100_000_000).default(0),
  exceededApproved: z.boolean().optional(),
  excessQuantity: z.number().min(0).max(100_000_000).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type SeasonalClosureItem = z.infer<typeof seasonalClosureItemSchema>;

export const seasonalWorkOrderClosureSchema = z.object({
  closedAt: z.string().trim().min(1).max(40),
  closedBy: z.number().int().positive().nullable().optional(),
  closedByName: z.string().trim().max(160).nullable().optional(),
  men: prayerMeasurementsSchema.nullable().optional(),
  women: prayerMeasurementsSchema.nullable().optional(),
  items: z.array(seasonalClosureItemSchema).min(1).max(30),
  totalAmountSar: z.number().min(0).max(100_000_000),
  hasQuantityOverrun: z.boolean().optional(),
  overrunSummary: z.string().trim().max(2000).nullable().optional(),
  notes: z.string().trim().max(2000).default(""),
  attachmentUrl: z.string().trim().max(1000).nullable().optional(),
  disbursementOrderId: z.number().int().positive().nullable().optional(),
  disbursementOrderNumber: z.string().trim().max(80).nullable().optional(),
  disbursementRequestId: z.number().int().positive().nullable().optional(),
  disbursementCreatedAt: z.string().trim().max(40).nullable().optional(),
  directDisbursementItemIds: z.array(z.string()).optional(),
  batchSettlements: z.partialRecord(z.enum(seasonalServiceIds), z.object({
    orderId: z.number().int().positive(),
    orderNumber: z.string(),
    requestId: z.number().int().positive(),
  })).optional(),
  prepaidWater: z.object({ supplierId: z.number().int().positive(), quantity: z.number().int().positive() }).optional(),
});
export type SeasonalWorkOrderClosure = z.infer<typeof seasonalWorkOrderClosureSchema>;

export const seasonalWorkOrderStatusIds = ["scheduled", "completed", "cancelled", "awaiting_schedule"] as const;
export type SeasonalWorkOrderStatus = (typeof seasonalWorkOrderStatusIds)[number];

export const seasonalWorkOrderStatusLabels: Record<SeasonalWorkOrderStatus, string> = {
  scheduled: "مجدول للتنفيذ",
  completed: "مغلق ومنفّذ",
  cancelled: "ملغي",
  awaiting_schedule: "بانتظار الجدولة",
};

export const seasonalWorkOrderSchema = z.object({
  id: z.string().trim().min(1).max(64),
  orderNumber: z.string().trim().min(1).max(64),
  services: z.array(z.enum(seasonalServiceIds)).default([]),
  extraServiceIds: z.array(z.string().trim().min(1).max(64)).default([]),
  scheduledFor: z.iso.date().nullable(),
  timeSlot: z.enum(seasonalTimeSlotIds).default("morning_early"),
  customTimeFrom: z.string().trim().max(16).nullable().optional(),
  customTimeTo: z.string().trim().max(16).nullable().optional(),
  assignedTo: z.number().int().positive().nullable().optional(),
  assigneeName: z.string().trim().max(160).nullable().optional(),
  supplierId: z.number().int().positive().nullable().optional(),
  contractorName: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(2000).optional(),
  status: z.enum(seasonalWorkOrderStatusIds).default("scheduled"),
  createdAt: z.string().trim().min(1).max(40),
  createdBy: z.number().int().positive().nullable().optional(),
  closure: seasonalWorkOrderClosureSchema.nullable().optional(),
  assignment: z.object({
    id: z.uuid(),
    assignedAt: z.iso.datetime(),
  }).optional(),
  mergedBatch: z.object({
    id: z.uuid(),
    mergedAt: z.iso.datetime(),
    source: z.literal("assignment-report").optional(),
  }).optional(),
}).refine(order => order.scheduledFor !== null || order.status === "awaiting_schedule" || order.status === "cancelled", {
  path: ["scheduledFor"],
  message: "أدخل تاريخ تنفيذ صالحاً.",
});
export type SeasonalWorkOrder = z.infer<typeof seasonalWorkOrderSchema>;

export function defaultUnitPriceSarForService(
  settings: SeasonalSettings,
  service: SeasonalService,
): number {
  const unitHalalas = settings.services[service]?.unitPriceHalalas ?? 0;
  return Number((unitHalalas / 100).toFixed(2));
}

export function buildPerformedFromWorkOrders(
  workOrders: ReadonlyArray<SeasonalWorkOrder> | null | undefined,
): SeasonalQuantities {
  const performed: SeasonalQuantities = {};
  if (!workOrders?.length) return performed;
  for (const wo of workOrders) {
    if (wo.status !== "completed" || !wo.closure) continue;
    for (const item of wo.closure.items) {
      if (item.kind === "standard" && item.service) {
        const scale = seasonalServices[item.service].scale;
        const scaledQty = Math.max(0, Math.round(item.actualQuantity * scale));
        performed[item.service] = (performed[item.service] ?? 0) + scaledQty;
      }
    }
  }
  return performed;
}

export function getSeasonalPerformedQuantities(request: {
  execution?: SeasonalExecution | null;
  workOrders?: readonly SeasonalWorkOrder[] | null;
}): SeasonalQuantities {
  return { ...request.execution?.performed, ...buildPerformedFromWorkOrders(request.workOrders) };
}

export function getSeasonalPerformedExtras(workOrders?: readonly SeasonalWorkOrder[] | null) {
  const quantities = new Map<string, number>();
  for (const order of workOrders ?? []) {
    if (order.status !== "completed" || !order.closure) continue;
    for (const item of order.closure.items) {
      if (item.kind === "extra" && item.extraServiceId) {
        quantities.set(item.extraServiceId, (quantities.get(item.extraServiceId) ?? 0) + item.actualQuantity);
      }
    }
  }
  return quantities;
}

export function areAllApprovedItemsClosed(request: {
  approved?: SeasonalQuantities | null;
  extraServices?: ReadonlyArray<SeasonalExtraServiceItem> | null;
  serviceApprovals?: SeasonalServiceApprovals | null;
  workOrders?: ReadonlyArray<SeasonalWorkOrder> | null;
}): boolean {
  const { approvedServices, approvedExtras } = getApprovedServicesSummary({
    status: "approved",
    requested: {},
    approved: request.approved,
    extraServices: request.extraServices,
    serviceApprovals: request.serviceApprovals,
  });
  if (approvedServices.length === 0 && approvedExtras.length === 0) return false;
  const closedStandard = new Set<SeasonalService>();
  const closedExtra = new Set<string>();
  for (const wo of request.workOrders ?? []) {
    if (wo.status !== "completed") continue;
    for (const s of wo.services) closedStandard.add(s);
    for (const ex of wo.extraServiceIds ?? []) closedExtra.add(ex);
  }
  return (
    approvedServices.every(s => closedStandard.has(s)) &&
    approvedExtras.every(ex => closedExtra.has(ex.id))
  );
}
