import { useId, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  SEASONAL_PLEDGE, SEASONAL_PRE_SUBMIT_NOTICE, SEASONAL_SUBMISSION_NOTICE,
  carpetArea, getSeasonalMosqueProfileUpdates, seasonalMosqueLimit, seasonalServiceIds, seasonalServiceLimitLabel, seasonalServices,
  type SeasonalExtraServiceItem, type SeasonalMosqueSnapshot, type SeasonalQuantities,
  type SeasonalService, type SeasonalRequestLimits,
} from "@shared/mawasim";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Droplets,
  FilePenLine,
  Loader2,
  MapPin,
  Plus,
  Ruler,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  Wallet,
  Wind,
  Wrench,
} from "lucide-react";

export type MawasimMosque = {
  id: number; name: string; city: string; district: string | null; address: string | null;
  capacity: number | null; area?: string | number | null; hasPrayerHall?: boolean | null;
  menLengthCm?: number | null; menWidthCm?: number | null;
  womenLengthCm?: number | null; womenWidthCm?: number | null;
  previous?: SeasonalMosqueSnapshot;
  linkedRequester?: { id: number; name: string; email: string | null; phone: string | null; requesterType: string | null } | null;
};

export function MawasimField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1.5 text-sm font-medium text-foreground">{label}{children}</label>;
}

export function displayQuantity(service: SeasonalService, quantity: number) {
  return (quantity / seasonalServices[service].scale).toLocaleString("ar-SA", { maximumFractionDigits: 2 });
}

export { SEASONAL_PRE_SUBMIT_NOTICE, SEASONAL_SUBMISSION_NOTICE } from "@shared/mawasim";

export function SeasonalRegistrationNotice({ className }: { className?: string }) {
  return (
    <div
      role="alert"
      dir="rtl"
      className={cn(
        "w-full rounded-2xl border border-amber-300/85 bg-gradient-to-l from-amber-50/95 via-amber-50/75 to-background p-4 sm:p-5 text-right text-amber-950 shadow-xs dark:border-amber-800/70 dark:from-amber-950/40 dark:via-amber-950/25 dark:to-background dark:text-amber-100",
        className,
      )}
    >
      <div className="flex items-start gap-3 sm:gap-3.5">
        <div className="mt-0.5 flex size-9 sm:size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
          <AlertTriangle className="size-4 sm:size-5" />
        </div>
        <div className="min-w-0 flex-1 space-y-1 text-right">
          <h2 className="text-sm sm:text-base font-extrabold leading-snug text-amber-900 dark:text-amber-200">
            تنبيه هام حول التسجيل
          </h2>
          <p className="text-xs sm:text-sm leading-relaxed text-amber-900/90 dark:text-amber-200/90">
            {SEASONAL_PRE_SUBMIT_NOTICE}
          </p>
        </div>
      </div>
    </div>
  );
}

const SERVICE_ICONS: Record<SeasonalService, typeof Sparkles> = {
  carpet: Sparkles,
  water: Droplets,
  maintenance: Wrench,
  audio: Volume2,
  fragrance: Wind,
};

const MAINTENANCE_QUANTITY_HINT = "تُطلب الصيانة بحسب حاجة المسجد، ولا توجد كمية محددة للمسجد.";

function serviceAvailabilityText(
  service: SeasonalService,
  requestable: boolean,
  ceiling: number,
  unit: string,
  staffAvailable?: number,
): string | null {
  if (!requestable) return staffAvailable === undefined ? "الخدمة غير متاحة للتقديم حاليًا" : "السعة غير متاحة حاليًا";
  const limitLabel = seasonalServiceLimitLabel(service);
  if (!limitLabel) return null;
  return Number.isFinite(ceiling)
    ? `${staffAvailable === undefined ? "حد اعتماد المسجد" : limitLabel}: ${displayQuantity(service, ceiling)} ${unit}`
    : staffAvailable === undefined ? null : `متاح في الموسم: ${displayQuantity(service, staffAvailable)} ${unit}`;
}

function FieldError({ id, message }: { id?: string; message?: string }) {
  return message ? <span id={id} role="alert" className="block text-xs font-medium text-destructive">{message}</span> : null;
}

function RequestInput({ label, error, ...props }: ComponentProps<typeof Input> & { label: string; error?: string }) {
  const errorId = useId();
  return (
    <MawasimField label={label}>
      <Input {...props} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
      <FieldError id={errorId} message={error} />
    </MawasimField>
  );
}

type Measurements = NonNullable<SeasonalMosqueSnapshot["men"]>;

function measurementErrors({ lengthCm, widthCm }: Measurements) {
  return {
    lengthCm: lengthCm === 0 ? "أدخل طول المصلى." : lengthCm < 1 || lengthCm > 100_000 ? "أدخل طولًا بين ٠٫٠١ و١٬٠٠٠ متر." : undefined,
    widthCm: widthCm === 0 ? "أدخل عرض المصلى." : widthCm < 1 || widthCm > 100_000 ? "أدخل عرضًا بين ٠٫٠١ و١٬٠٠٠ متر." : undefined,
  };
}

export function PrayerMeasurements({ label, value, fallbackArea, errors, onChange }: {
  label: string;
  value: Measurements;
  fallbackArea?: string | number | null;
  errors?: ReturnType<typeof measurementErrors>;
  onChange: (value: Measurements) => void;
}) {
  const numericFallback = fallbackArea !== null && fallbackArea !== undefined ? Number(fallbackArea) : 0;
  const areaSqM = value.lengthCm && value.widthCm
    ? ((value.lengthCm * value.widthCm) / 10000).toLocaleString("ar-SA", { maximumFractionDigits: 2 })
    : numericFallback > 0
      ? numericFallback.toLocaleString("ar-SA", { maximumFractionDigits: 2 })
      : "";
  const isMissingDimensions = !value.lengthCm || !value.widthCm;
  return (
    <fieldset className="rounded-xl border border-border/60 bg-muted/20 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <legend className="flex items-center gap-1.5 text-sm font-bold text-foreground">
          <Ruler className="size-4 text-primary" />
          {label}
        </legend>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <RequestInput
          label="الطول بالمتر"
          error={errors?.lengthCm}
          required
          type="number"
          min="0.01"
          max="1000"
          step="0.01"
          placeholder="مثال: 20"
          className="h-9 rounded-lg bg-background tabular-nums"
          value={value.lengthCm ? value.lengthCm / 100 : ""}
          onChange={event => onChange({ ...value, lengthCm: Math.round(Number(event.target.value) * 100) })}
        />
        <RequestInput
          label="العرض بالمتر"
          error={errors?.widthCm}
          required
          type="number"
          min="0.01"
          max="1000"
          step="0.01"
          placeholder="مثال: 15"
          className="h-9 rounded-lg bg-background tabular-nums"
          value={value.widthCm ? value.widthCm / 100 : ""}
          onChange={event => onChange({ ...value, widthCm: Math.round(Number(event.target.value) * 100) })}
        />
        <MawasimField label="المساحة (م²)">
          <Input
            type="text"
            readOnly
            tabIndex={-1}
            placeholder="تُحسب تلقائياً"
            className="h-9 rounded-lg bg-muted/50 font-semibold text-primary tabular-nums cursor-default"
            value={areaSqM ? `${areaSqM} م²` : ""}
          />
        </MawasimField>
      </div>
      {isMissingDimensions && (
        <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-400">
          يرجى تعبئة الطول بالمتر والعرض بالمتر لحساب المساحة تلقائياً.
        </p>
      )}
    </fieldset>
  );
}

const emptyMeasurements = { lengthCm: 0, widthCm: 0 };

const MOSQUE_LOCATION_FIELDS = [
  ["city", "المدينة", "مثال: أبها"],
  ["district", "الحي", "مثال: المنسك"],
  ["address", "العنوان والشارع", "وصف مختصر لموقع المسجد"],
] as const;
const WORSHIPPERS_LABEL = "عدد المصلين التقريبي";

function MosqueProfileUpdateNotice({ fields, confirmation = false }: {
  fields: string[];
  confirmation?: boolean;
}) {
  if (fields.length === 0) return null;

  return (
    <Alert
      role={confirmation ? "alert" : "status"}
      className="rounded-xl border-amber-300 bg-amber-50/90 text-right text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100"
    >
      <FilePenLine className="text-amber-700 dark:text-amber-300" aria-hidden="true" />
      <AlertTitle className="text-sm font-bold">تحديث بيانات ملف المسجد</AlertTitle>
      <AlertDescription className="text-xs text-amber-900 dark:text-amber-200 sm:text-sm">
        <p>
          {confirmation
            ? "سيتم تحديث بيانات ملف المسجد بالمعلومات المدخلة عند إرسال الطلب. هل أنت متأكد من المتابعة؟"
            : "ستُحفَظ التعديلات التالية في ملف المسجد عند تأكيد إرسال الطلب."}
        </p>
        <p className="font-semibold">{fields.join("، ")}</p>
      </AlertDescription>
    </Alert>
  );
}

type ExtraServiceDraft = {
  id: string;
  category: SeasonalService;
  quantity: number;
  notes: string;
};

function createExtraServiceDraft(category: SeasonalService): ExtraServiceDraft {
  return {
    id: `extra_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    category,
    quantity: 1,
    notes: "",
  };
}

export default function MawasimRequestForm({ season, mosque, requestableServices, capacity, allowExtraServices = false, onSubmitted }: {
  season: { id: number; settings: SeasonalRequestLimits };
  mosque: MawasimMosque;
  allowExtraServices?: boolean;
  onSubmitted: () => void;
} & (
  | { requestableServices: SeasonalService[]; capacity?: never }
  | { requestableServices?: never; capacity: { service: SeasonalService; available: number }[] }
)) {
  const previous = mosque.previous;
  const savedMen = mosque.menLengthCm && mosque.menWidthCm
    ? { lengthCm: mosque.menLengthCm, widthCm: mosque.menWidthCm }
    : null;
  const savedWomen = mosque.womenLengthCm && mosque.womenWidthCm
    ? { lengthCm: mosque.womenLengthCm, widthCm: mosque.womenWidthCm }
    : null;
  const [snapshot, setSnapshot] = useState<SeasonalMosqueSnapshot>({
    city: previous?.city?.trim() || mosque.city || "",
    district: previous?.district?.trim() || mosque.district || "",
    address: previous?.address?.trim() || mosque.address || "",
    worshippers: previous?.worshippers || mosque.capacity || 0,
    men: previous?.men ?? savedMen ?? emptyMeasurements,
    women: previous?.women ?? savedWomen ?? (mosque.hasPrayerHall ? emptyMeasurements : null),
  });
  const [requested, setRequested] = useState<SeasonalQuantities>({});
  const [extraServices, setExtraServices] = useState<ExtraServiceDraft[]>([]);
  const [specialRequest, setSpecialRequest] = useState("");
  const [pledge, setPledge] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    payload: {
      seasonId: number;
      mosqueId: number;
      snapshot: SeasonalMosqueSnapshot;
      requested: SeasonalQuantities;
      extraServices?: SeasonalExtraServiceItem[];
      specialRequest: string;
      pledge: true;
    };
    selectedItems: { service: SeasonalService; label: string; unit: string; requested: number }[];
    extraItems: SeasonalExtraServiceItem[];
    exceeded: { service: SeasonalService; label: string; unit: string; requested: number; ceiling: number }[];
    mosqueProfileChanges: string[];
  } | null>(null);
  const waterErrorId = useId();
  const carpetErrorId = useId();
  const servicesId = useId();
  const carpetMeasurementsId = useId();
  const notesId = useId();
  const pledgeErrorId = useId();
  const confirmTitleRef = useRef<HTMLHeadingElement>(null);
  const utils = trpc.useUtils();
  const submit = trpc.mawasim.submit.useMutation({
    onError: error => toast.error(error.message),
  });

  const carpetRequested = Boolean(requested.carpet);
  const men = snapshot.men ?? emptyMeasurements;
  const area = carpetArea(men, snapshot.women);
  const water = requested.water ?? 0;
  const mosqueCeiling = (service: SeasonalService) =>
    seasonalMosqueLimit(service, season.settings, snapshot.worshippers);
  const serviceCurrentAmount = (service: SeasonalService) =>
    service === "carpet" ? (carpetRequested ? area : 0) : (requested[service] ?? 0);
  const isExceedingCeiling = (service: SeasonalService) => {
    const ceiling = mosqueCeiling(service);
    const amount = serviceCurrentAmount(service);
    return amount > 0 && Number.isFinite(ceiling) && amount > ceiling;
  };
  const enabledServices = seasonalServiceIds.filter(service => season.settings.services[service].enabled);
  const disabledServices = seasonalServiceIds.filter(service => !season.settings.services[service].enabled);
  const canAttachExtraServices = allowExtraServices && disabledServices.length > 0;
  const menErrors = carpetRequested ? measurementErrors(men) : undefined;
  const womenErrors = carpetRequested && snapshot.women ? measurementErrors(snapshot.women) : undefined;
  const mosqueProfileUpdates = getSeasonalMosqueProfileUpdates(mosque, {
    ...snapshot,
    men: menErrors?.lengthCm || menErrors?.widthCm ? null : snapshot.men,
    women: womenErrors?.lengthCm || womenErrors?.widthCm ? null : snapshot.women,
  }, carpetRequested);
  const prayerHallProfileChanges: string[] = [];
  if (mosqueProfileUpdates.menLengthCm !== undefined || mosqueProfileUpdates.menWidthCm !== undefined || mosqueProfileUpdates.area !== undefined) {
    prayerHallProfileChanges.push("قياسات مصلى الرجال");
  }
  if (mosqueProfileUpdates.hasPrayerHall || mosqueProfileUpdates.womenLengthCm !== undefined || mosqueProfileUpdates.womenWidthCm !== undefined) {
    prayerHallProfileChanges.push("بيانات مصلى النساء");
  }
  const extraServicesQuantityErrors = canAttachExtraServices
    ? extraServices.map(item =>
        item.category !== "maintenance" && (!Number.isFinite(item.quantity) || item.quantity <= 0)
          ? "أدخل كمية موجبة."
          : undefined,
      )
    : [];
  const hasSelectedService =
    Object.values(requested).some(amount => amount > 0) ||
    (canAttachExtraServices && extraServices.length > 0);
  const errors = {
    city: snapshot.city.trim() ? undefined : "أدخل اسم المدينة.",
    district: snapshot.district.trim() ? undefined : "أدخل اسم الحي.",
    address: snapshot.address.trim() ? undefined : "أدخل عنوان المسجد.",
    worshippers: snapshot.worshippers === 0 ? "أدخل عدد المصلين التقريبي."
      : !Number.isInteger(snapshot.worshippers) || snapshot.worshippers < 1 || snapshot.worshippers > 100_000
        ? "أدخل عددًا صحيحًا بين ١ و١٠٠٬٠٠٠." : undefined,
    services: hasSelectedService
      ? undefined
      : canAttachExtraServices
        ? "اختر خدمة واحدة على الأقل أو أضف خدمة إضافية للطلب."
        : "اختر خدمة واحدة على الأقل.",
    water: !Number.isInteger(water) || water < 0 ? "أدخل عددًا صحيحًا غير سالب من الكراتين." : undefined,
    carpet: carpetRequested && area === 0 && !menErrors?.lengthCm && !menErrors?.widthCm
      ? "مساحة غسيل الفرش يجب أن تكون ٠٫٠١ متر مربع على الأقل." : undefined,
    pledge: pledge ? undefined : "أكّد التعهّد بصحة البيانات قبل الإرسال.",
  };
  const basicProfileChanges: string[] = MOSQUE_LOCATION_FIELDS
    .filter(([key]) => !errors[key] && mosqueProfileUpdates[key] !== undefined)
    .map(([, label]) => label);
  if (!errors.worshippers && mosqueProfileUpdates.capacity !== undefined) basicProfileChanges.push(WORSHIPPERS_LABEL);
  const hasWaterError = showErrors && Boolean(errors.water);
  const setSnapshotValue = <K extends keyof SeasonalMosqueSnapshot,>(key: K, value: SeasonalMosqueSnapshot[K]) =>
    setSnapshot(current => ({ ...current, [key]: value }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submit.isPending) return;
    setShowErrors(true);
    if (
      extraServicesQuantityErrors.some(Boolean) ||
      [...Object.values(errors), ...Object.values(menErrors ?? {}), ...Object.values(womenErrors ?? {})].some(Boolean)
    ) {
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>("[aria-invalid=true], [data-service-error]")?.focus());
      return;
    }
    const selectedItems = enabledServices
      .filter(service => serviceCurrentAmount(service) > 0)
      .map(service => ({
        service,
        label: seasonalServices[service].label,
        unit: seasonalServices[service].unit,
        requested: serviceCurrentAmount(service),
      }));
    const normalizedExtraServices: SeasonalExtraServiceItem[] = canAttachExtraServices
      ? extraServices.map(item => {
          const meta = seasonalServices[item.category];
          return {
            id: item.id,
            category: item.category,
            title: meta.label,
            quantity: item.category === "maintenance" ? 1 : Number(item.quantity),
            unit: meta.unit,
            costHalalas: 0,
            ...(item.notes.trim() ? { notes: item.notes.trim() } : {}),
          };
        })
      : [];
    const exceeded = enabledServices
      .filter(isExceedingCeiling)
      .map(service => ({
        service,
        label: seasonalServices[service].label,
        unit: seasonalServices[service].unit,
        requested: serviceCurrentAmount(service),
        ceiling: mosqueCeiling(service),
      }));

    // Defer backend submission until the user confirms inside the pre-submit alert dialog.
    setPendingConfirm({
      payload: {
        seasonId: season.id,
        mosqueId: mosque.id,
        snapshot: carpetRequested ? snapshot : { ...snapshot, men: null, women: null },
        requested: { ...requested, carpet: carpetRequested ? area : 0 },
        ...(normalizedExtraServices.length > 0 ? { extraServices: normalizedExtraServices } : {}),
        specialRequest,
        pledge: true,
      },
      selectedItems,
      extraItems: normalizedExtraServices,
      exceeded,
      mosqueProfileChanges: [...basicProfileChanges, ...prayerHallProfileChanges],
    });
  }

  async function handleConfirmSubmit() {
    if (!pendingConfirm || submit.isPending) return;
    try {
      const result = await submit.mutateAsync(pendingConfirm.payload);
      await Promise.all([utils.mawasim.invalidate(), utils.mosques.invalidate()]);
      toast.success("تم تسجيل طلب برنامج مواسم رقم " + result.id, {
        description: SEASONAL_SUBMISSION_NOTICE,
      });
      setPendingConfirm(null);
      onSubmitted();
    } catch {
      /* Mutation onError displays the server error. */
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-6">
      {/* Section 1: Mosque Details */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader className="border-b border-border/50 bg-muted/20 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Building2 className="size-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold">بيانات مسجد {mosque.name}</CardTitle>
                <CardDescription className="text-xs">
                  راجع بيانات المسجد وعدّل ما يلزم قبل إرسال الطلب.
                </CardDescription>
              </div>
            </div>
            {mosque.area && Number(mosque.area) > 0 ? (
              <Badge variant="outline" className="rounded-lg bg-background text-xs font-semibold text-primary">
                المساحة المسجلة: {Number(mosque.area).toLocaleString("ar-SA")} م²
              </Badge>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {MOSQUE_LOCATION_FIELDS.map(([key, label, placeholder]) => (
              <RequestInput
                key={key}
                label={label}
                error={showErrors ? errors[key] : undefined}
                required
                value={snapshot[key]}
                placeholder={placeholder}
                className="h-10 rounded-xl bg-background"
                maxLength={key === "city" || key === "district" ? 100 : 500}
                onChange={event => setSnapshotValue(key, event.target.value)}
              />
            ))}
            <RequestInput
              label={WORSHIPPERS_LABEL}
              error={showErrors ? errors.worshippers : undefined}
              required
              type="number"
              min="1"
              max="100000"
              placeholder="مثال: 250"
              className="h-10 rounded-xl bg-background tabular-nums"
              value={snapshot.worshippers || ""}
              onChange={event => setSnapshotValue("worshippers", Number(event.target.value))}
            />
          </div>
          <MosqueProfileUpdateNotice fields={basicProfileChanges} />
        </CardContent>
      </Card>

      {/* Section 2: Requested Services */}
      <Card className="border-border/60 shadow-xs">
        <CardHeader className="border-b border-border/50 bg-muted/20 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="size-5" />
            </div>
            <div>
              <CardTitle className="text-base font-bold">الخدمات المطلوبة</CardTitle>
              <CardDescription className="text-xs">
                اختر الخدمات المطلوبة من مربعات الاختيار. لطلب سقيا الماء، أدخل عدد الكراتين مباشرةً.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          {enabledServices.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
              لا توجد خدمات مفعّلة في هذا الموسم حالياً.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {enabledServices.map(service => {
                const meta = seasonalServices[service];
                const Icon = SERVICE_ICONS[service];
                const staffAvailable = capacity ? capacity.find(row => row.service === service)?.available ?? 0 : undefined;
                const requestable = requestableServices?.includes(service) ?? ((staffAvailable ?? 0) > 0);
                const ceiling = mosqueCeiling(service);
                const selected = Boolean(requested[service]);
                const disabled = !requestable && !selected;
                const availabilityText = serviceAvailabilityText(service, requestable, ceiling, meta.unit, staffAvailable);
                const helpId = `${servicesId}-${service}`;
                const hasCarpetError = service === "carpet" && showErrors && Boolean(errors.carpet);

                return (
                  <div
                    key={service}
                    className={cn(
                      "min-w-0 space-y-2 rounded-xl border p-4 transition-colors",
                      selected
                        ? "border-primary/50 bg-primary/5 shadow-2xs"
                        : "border-border/60 bg-background hover:border-border"
                    )}
                  >
                    {service === "water" ? (
                      <MawasimField label="سقيا الماء (كرتون)">
                        <div className="flex items-center gap-2">
                          <Icon className="size-4 text-sky-600 shrink-0" />
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            disabled={disabled}
                            aria-invalid={hasWaterError || undefined}
                            aria-describedby={hasWaterError ? `${helpId} ${waterErrorId}` : helpId}
                            placeholder="عدد الكراتين"
                            className="h-9 rounded-lg bg-background tabular-nums"
                            value={requested.water || ""}
                            onChange={event => setRequested(current => ({ ...current, water: Number(event.target.value) }))}
                          />
                        </div>
                        <FieldError id={waterErrorId} message={showErrors ? errors.water : undefined} />
                      </MawasimField>
                    ) : (
                      <label className={cn("flex items-center justify-between gap-2 text-sm font-semibold", disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer")}>
                        <span className="flex items-center gap-2">
                          <Icon className="size-4 text-primary shrink-0" />
                          <span>{meta.label}</span>
                        </span>
                        <input
                          type="checkbox"
                          className="size-4 rounded accent-primary"
                          checked={selected}
                          disabled={disabled}
                          aria-controls={service === "carpet" && selected ? carpetMeasurementsId : undefined}
                          aria-invalid={hasCarpetError || undefined}
                          aria-describedby={hasCarpetError ? `${helpId} ${carpetErrorId}` : helpId}
                          onChange={event => {
                            const checked = event.target.checked;
                            setRequested(current => ({ ...current, [service]: Number(checked) }));
                          }}
                        />
                      </label>
                    )}
                    <div id={helpId} className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                      {service === "carpet" && !disabled && (
                        selected ? (
                          <a href={`#${carpetMeasurementsId}`} className="font-semibold text-primary underline underline-offset-4">
                            راجع قياسات المصليات أدناه
                          </a>
                        ) : (
                          <p>تظهر حقول قياسات المصليات أسفل الخدمات عند الاختيار.</p>
                        )
                      )}
                      {service === "maintenance" && <p>{MAINTENANCE_QUANTITY_HINT}</p>}
                      {(service === "audio" || service === "fragrance") && !disabled && (
                        <p>{selected ? "تم اختيار الخدمة لهذا المسجد." : "يكفي اختيار الخدمة لإضافتها إلى الطلب."}</p>
                      )}
                      {availabilityText && <p>{availabilityText}</p>}
                    </div>
                    {service === "maintenance" && selected && (
                      <a href={`#${notesId}`} className="text-xs font-semibold text-primary underline underline-offset-4">
                        إضافة تفاصيل الصيانة في الملاحظات (اختياري)
                      </a>
                    )}
                    {service === "carpet" && <FieldError id={carpetErrorId} message={showErrors ? errors.carpet : undefined} />}
                  </div>
                );
              })}
            </div>
          )}

          {carpetRequested && (
            <section
              id={carpetMeasurementsId}
              aria-labelledby={`${carpetMeasurementsId}-title`}
              tabIndex={-1}
              className="scroll-mt-24 space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Ruler className="size-4" />
                  </div>
                  <div>
                    <h3 id={`${carpetMeasurementsId}-title`} className="text-sm font-bold text-foreground">قياسات المصليات لغسيل الفرش</h3>
                    <p className="text-xs text-muted-foreground">
                      أدخل أبعاد المصليات بدقة لحساب المساحة المطلوبة تلقائيًا
                    </p>
                  </div>
                </div>
                {area > 0 && (
                  <p className="text-xs font-semibold text-primary">
                    المساحة المطلوبة {displayQuantity("carpet", area)} {seasonalServices.carpet.unit}
                  </p>
                )}
                {Boolean((previous?.men?.lengthCm && previous?.men?.widthCm) || (savedMen?.lengthCm && savedMen?.widthCm)) && (
                  <Badge variant="outline" className="rounded-lg bg-background text-[11px] font-semibold text-primary">
                    قياسات مسجلة مسبقاً — يرجى التأكد أو التعديل
                  </Badge>
                )}
              </div>

              <PrayerMeasurements
                label="مصلى الرجال"
                value={men}
                fallbackArea={mosque.area}
                errors={showErrors ? menErrors : undefined}
                onChange={value => setSnapshotValue("men", value)}
              />

              <div className="flex items-center justify-between rounded-xl border border-border/60 bg-background/80 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">يوجد مصلى نساء</p>
                  <p className="text-xs text-muted-foreground">فعّل هذا الخيار لإدخال أبعاد مصلى النساء</p>
                </div>
                <Switch
                  checked={Boolean(snapshot.women)}
                  onCheckedChange={checked => {
                    setSnapshotValue("women", checked ? previous?.women ?? savedWomen ?? emptyMeasurements : null);
                  }}
                  aria-label="يوجد مصلى نساء"
                  className="cursor-pointer"
                />
              </div>

              {snapshot.women && (
                <PrayerMeasurements
                  label="مصلى النساء"
                  value={snapshot.women}
                  errors={showErrors ? womenErrors : undefined}
                  onChange={value => setSnapshotValue("women", value)}
                />
              )}
              <MosqueProfileUpdateNotice fields={prayerHallProfileChanges} />
            </section>
          )}

          {showErrors && errors.services && (
            <p data-service-error tabIndex={-1}><FieldError message={errors.services} /></p>
          )}

          {canAttachExtraServices && (
            <div className="space-y-3 rounded-2xl border border-dashed border-primary/35 bg-primary/[0.03] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Wallet className="size-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">إضافة خدمة أخرى (تُقدّم عند توفر الدعم)</h3>
                    <p className="text-xs text-muted-foreground">
                      يمكنك إضافة احتياجات أخرى للمسجد من الخدمات غير المتاحة ضمن الموسم الحالي، على أن يتم تنفيذها عند توفر الدعم اللازم.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const defaultCat = disabledServices[0];
                    if (defaultCat) {
                      setExtraServices(current => [...current, createExtraServiceDraft(defaultCat)]);
                    }
                  }}
                  className="gap-1.5 rounded-xl border-primary/40 bg-background text-primary hover:bg-primary/5 cursor-pointer"
                >
                  <Plus className="size-4" />
                  <span>إضافة خدمة أخرى</span>
                </Button>
              </div>

              {extraServices.length > 0 && (
                <div className="space-y-3">
                  {extraServices.map((item, idx) => {
                    const selectedMeta = seasonalServices[item.category];
                    return (
                      <div key={item.id} className="space-y-3 rounded-xl border border-border/70 bg-background p-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-2">
                          <span className="text-xs font-bold text-primary">خدمة إضافية #{idx + 1}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setExtraServices(current => current.filter(row => row.id !== item.id))}
                            className="h-7 gap-1 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                            <span>إزالة</span>
                          </Button>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <MawasimField label="نوع الخدمة">
                            <Select
                              value={item.category}
                              onValueChange={val => {
                                const nextCategory = val as SeasonalService;
                                setExtraServices(current =>
                                  current.map(row => (row.id === item.id ? { ...row, category: nextCategory } : row)),
                                );
                              }}
                            >
                              <SelectTrigger className="h-9 w-full rounded-lg bg-background">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {disabledServices.map(cat => (
                                  <SelectItem key={cat} value={cat}>
                                    {seasonalServices[cat].label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </MawasimField>

                          {item.category === "maintenance" ? (
                            <p className="self-center text-xs leading-relaxed text-muted-foreground">{MAINTENANCE_QUANTITY_HINT}</p>
                          ) : (
                            <RequestInput
                              label={`الكمية (${selectedMeta.unit})`}
                              error={showErrors ? extraServicesQuantityErrors[idx] : undefined}
                              required
                              type="number"
                              min="0.01"
                              step="any"
                              className="h-9 rounded-lg bg-background tabular-nums"
                              value={item.quantity || ""}
                              onChange={event => {
                                const value = Number(event.target.value);
                                setExtraServices(current =>
                                  current.map(row => (row.id === item.id ? { ...row, quantity: value } : row)),
                                );
                              }}
                            />
                          )}
                        </div>

                        <MawasimField label="ملاحظات البند (اختياري)">
                          <Input
                            value={item.notes}
                            maxLength={500}
                            placeholder="تفاصيل إضافية حول هذه الخدمة أو المبرر..."
                            className="h-9 rounded-lg bg-background"
                            onChange={event => {
                              const value = event.target.value;
                              setExtraServices(current =>
                                current.map(row => (row.id === item.id ? { ...row, notes: value } : row)),
                              );
                            }}
                          />
                        </MawasimField>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <MawasimField label="طلب خاص أو ملاحظات إضافية (اختياري)">
            <Textarea
              id={notesId}
              value={specialRequest}
              maxLength={2000}
              placeholder="أي ملاحظات إضافية أو احتياج خاص بالمسجد..."
              className="scroll-mt-24 rounded-xl bg-background"
              onChange={event => setSpecialRequest(event.target.value)}
            />
          </MawasimField>
        </CardContent>
      </Card>

      {/* Pledge & Submit */}
      <Card className="border-border/60 shadow-xs">
        <CardContent className="space-y-4 p-5">
          <div className="space-y-3 text-sm">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                className="mt-1 size-4 rounded accent-primary"
                required
                type="checkbox"
                checked={pledge}
                aria-invalid={showErrors && errors.pledge ? true : undefined}
                aria-describedby={showErrors && errors.pledge ? pledgeErrorId : undefined}
                onChange={event => setPledge(event.target.checked)}
              />
              <span>{SEASONAL_PLEDGE}</span>
            </label>
            <FieldError id={pledgeErrorId} message={showErrors ? errors.pledge : undefined} />
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CheckCircle2 className="size-3.5 text-primary" />
              يخضع تقديم الخدمة للمراجعة وتوفر الدعم والسعة المتاحة.
            </p>
          </div>

          <div className="flex justify-end border-t border-border/60 pt-4">
            <Button
              type="submit"
              disabled={submit.isPending}
              className="h-11 gap-2 rounded-xl px-6 font-bold shadow-sm cursor-pointer"
            >
              {submit.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              <span>{submit.isPending ? "جارٍ الإرسال…" : "إرسال طلب برنامج مواسم"}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(pendingConfirm)}
        onOpenChange={open => {
          if (!open && !submit.isPending) {
            setPendingConfirm(null);
          }
        }}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-5 text-right sm:max-w-xl sm:p-6"
          onOpenAutoFocus={event => {
            event.preventDefault();
            confirmTitleRef.current?.focus();
          }}
        >
          <DialogHeader className="items-start space-y-2 pe-8 text-right sm:text-right">
            <DialogTitle ref={confirmTitleRef} tabIndex={-1} className="flex w-full items-center justify-start gap-2.5 text-right text-base sm:text-lg font-extrabold text-foreground">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                <AlertTriangle className="size-5" />
              </span>
              <span>تنبيه وتأكيد قبل إرسال الطلب</span>
            </DialogTitle>
            <DialogDescription className="w-full text-right text-xs sm:text-sm text-muted-foreground leading-relaxed">
              يرجى قراءة التنبيه ومراجعة بيانات طلب مسجد <strong className="text-foreground">{mosque.name}</strong> قبل التأكيد النهائي.
            </DialogDescription>
          </DialogHeader>

          {pendingConfirm && <MosqueProfileUpdateNotice fields={pendingConfirm.mosqueProfileChanges} confirmation />}

          <Alert className="rounded-xl border-amber-300 bg-amber-50/90 text-right text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100">
            <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
            <AlertTitle className="text-right text-sm font-bold text-amber-900 dark:text-amber-200">
              تنبيه هام حول التسجيل
            </AlertTitle>
            <AlertDescription className="text-right text-xs sm:text-sm leading-relaxed text-amber-900/90 dark:text-amber-200/90">
              {SEASONAL_PRE_SUBMIT_NOTICE}
            </AlertDescription>
          </Alert>

          {pendingConfirm && (pendingConfirm.selectedItems.length > 0 || pendingConfirm.extraItems.length > 0) && (
            <div className="space-y-2 rounded-xl border border-border/70 bg-muted/30 p-3.5 text-right text-xs">
              <p className="font-bold text-foreground">ملخص الخدمات المطلوبة:</p>
              <div className="space-y-1.5">
                {pendingConfirm.selectedItems.map(item => (
                  <div key={item.service} className="flex flex-wrap items-center justify-start gap-2 text-right text-muted-foreground">
                    <span className="font-medium text-foreground">{item.label}:</span>
                    <span className="font-bold text-primary tabular-nums">
                      {item.service === "maintenance" ? "حسب حاجة المسجد" : `${displayQuantity(item.service, item.requested)} ${item.unit}`}
                    </span>
                  </div>
                ))}
                {pendingConfirm.extraItems.map(item => (
                  <div key={item.id} className="flex flex-wrap items-center justify-start gap-2 text-right text-muted-foreground">
                    <span className="font-medium text-foreground">خدمة إضافية ({item.title}):</span>
                    <span className="font-bold text-primary tabular-nums">
                      {item.category === "maintenance" ? "حسب حاجة المسجد" : `${item.quantity} ${item.unit}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {pendingConfirm && pendingConfirm.exceeded.length > 0 && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-right text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <p className="font-semibold">
                علمًا أن الحد الأقصى المسموح به للمسجد للخدمات التالية هو:
              </p>
              {pendingConfirm.exceeded.map(item => (
                <div key={item.service} className="flex flex-wrap items-center justify-start gap-x-2 gap-y-1 text-right">
                  <span className="font-bold">{item.label}:</span>
                  <span>
                    المطلوب: <strong className="tabular-nums">{displayQuantity(item.service, item.requested)} {item.unit}</strong> · الحد الأقصى للمسجد:{" "}
                    <strong className="tabular-nums">{displayQuantity(item.service, item.ceiling)} {item.unit}</strong>
                  </span>
                </div>
              ))}
            </div>
          )}

          <DialogFooter className="flex-row flex-wrap items-center justify-start sm:justify-start gap-2 pt-2">
            <Button
              type="button"
              disabled={submit.isPending}
              onClick={() => void handleConfirmSubmit()}
              className="gap-2 rounded-xl font-bold shadow-sm cursor-pointer"
            >
              {submit.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              <span>
                {submit.isPending
                  ? "جارٍ إرسال الطلب…"
                  : pendingConfirm?.mosqueProfileChanges.length
                    ? "تأكيد التحديث وإرسال الطلب"
                    : "تأكيد وإرسال الطلب"}
              </span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={submit.isPending}
              onClick={() => setPendingConfirm(null)}
              className="rounded-xl font-semibold cursor-pointer"
            >
              مراجعة وتعديل
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
