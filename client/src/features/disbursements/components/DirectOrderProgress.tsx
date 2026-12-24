import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const customDirectOrderSteps = [
  "نوع أمر الصرف",
  "تفاصيل الأمر",
  "البيانات المالية",
];
export const mawasimDirectOrderSteps = [
  "الموسم وأوامر الإغلاق",
  "تعبئة البيانات",
  "المراجعة",
];

export function DirectOrderProgress({
  labels,
  current,
  firstStep = 1,
}: {
  labels: readonly string[];
  current: number;
  firstStep?: number;
}) {
  return (
    <ol
      aria-label="خطوات إنشاء أمر الصرف"
      start={firstStep}
      className="relative mx-auto flex max-w-xl items-start justify-between gap-2 px-1 py-1 before:absolute before:inset-x-14 before:top-5 before:h-0.5 before:rounded-full before:bg-border sm:px-4 sm:py-2 sm:before:top-6"
    >
      {labels.map((label, index) => {
        const step = index + firstStep;
        return (
          <li
            key={label}
            aria-current={step === current ? "step" : undefined}
            className="z-10 flex flex-1 flex-col items-center gap-1.5 text-center"
          >
            <span
              className={cn(
                "grid size-8 place-items-center rounded-full border text-xs font-bold sm:size-9",
                step === current
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : step < current
                    ? "border-primary/20 bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground"
              )}
            >
              {step < current ? (
                <Check className="size-4" aria-label="مكتملة" />
              ) : (
                step.toLocaleString("ar-SA")
              )}
            </span>
            <span
              className={cn(
                "text-[10px] font-semibold leading-tight sm:text-xs",
                step === current ? "text-primary" : "text-muted-foreground"
              )}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
