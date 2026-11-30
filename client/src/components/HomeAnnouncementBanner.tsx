import { Link } from "wouter";
import { ArrowLeft, ExternalLink, Megaphone, MoonStar, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { HomeBannerSettings, HomeBannerVariant } from "@shared/homeBanner";

const VARIANT_STYLES: Record<
  HomeBannerVariant,
  {
    wrapper: string;
    glow: string;
    iconBox: string;
    badge: string;
    button: string;
    note: string;
  }
> = {
  emerald: {
    wrapper:
      "border-emerald-200/80 bg-gradient-to-l from-emerald-50/95 via-teal-50/75 to-white dark:border-emerald-800/70 dark:from-emerald-950/55 dark:via-teal-950/35 dark:to-card",
    glow: "bg-emerald-400/20",
    iconBox: "bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-emerald-600/25",
    badge: "bg-emerald-600 text-white",
    button: "bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20",
    note: "text-emerald-800/85 dark:text-emerald-300/90",
  },
  teal: {
    wrapper:
      "border-teal-200/80 bg-gradient-to-l from-teal-50/95 via-cyan-50/75 to-white dark:border-teal-800/70 dark:from-teal-950/55 dark:via-cyan-950/35 dark:to-card",
    glow: "bg-teal-400/20",
    iconBox: "bg-gradient-to-br from-teal-600 to-cyan-700 text-white shadow-teal-600/25",
    badge: "bg-teal-600 text-white",
    button: "bg-teal-600 hover:bg-teal-700 text-white shadow-teal-600/20",
    note: "text-teal-800/85 dark:text-teal-300/90",
  },
  amber: {
    wrapper:
      "border-amber-300/85 bg-gradient-to-l from-amber-50/95 via-orange-50/70 to-white dark:border-amber-800/70 dark:from-amber-950/50 dark:via-orange-950/30 dark:to-card",
    glow: "bg-amber-400/25",
    iconBox: "bg-gradient-to-br from-amber-600 to-orange-600 text-white shadow-amber-600/25",
    badge: "bg-amber-600 text-white",
    button: "bg-amber-600 hover:bg-amber-700 text-white shadow-amber-600/20",
    note: "text-amber-900/85 dark:text-amber-300/90",
  },
  rose: {
    wrapper:
      "border-rose-300/85 bg-gradient-to-l from-rose-50/95 via-red-50/70 to-white dark:border-rose-800/70 dark:from-rose-950/50 dark:via-red-950/30 dark:to-card",
    glow: "bg-rose-400/20",
    iconBox: "bg-gradient-to-br from-rose-600 to-red-600 text-white shadow-rose-600/25",
    badge: "bg-rose-600 text-white",
    button: "bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/20",
    note: "text-rose-900/85 dark:text-rose-300/90",
  },
};

export function HomeAnnouncementBanner({
  banner,
  className,
}: {
  banner: HomeBannerSettings;
  className?: string;
}) {
  if (!banner.enabled) return null;
  const style = VARIANT_STYLES[banner.variant] ?? VARIANT_STYLES.emerald;
  const isExternal = /^https?:\/\//i.test(banner.buttonUrl.trim());
  const BannerIcon =
    banner.variant === "rose" || banner.variant === "amber" ? Megaphone : banner.variant === "emerald" ? MoonStar : Sparkles;

  const ctaButton = (
    <Button
      size="lg"
      className={cn(
        "h-11 sm:h-12 px-6 rounded-xl font-extrabold text-sm shadow-md transition-all gap-2 w-full sm:w-auto shrink-0 cursor-pointer",
        style.button,
      )}
    >
      <BannerIcon className="size-4 shrink-0" />
      <span>{banner.buttonText}</span>
      {isExternal ? <ExternalLink className="size-4 shrink-0" /> : <ArrowLeft className="size-4 shrink-0" />}
    </Button>
  );

  return (
    <div
      dir="rtl"
      className={cn(
        "relative overflow-hidden rounded-2xl sm:rounded-3xl border p-5 sm:p-6 md:p-7 shadow-sm transition-all",
        style.wrapper,
        className,
      )}
    >
      <div className={cn("pointer-events-none absolute -left-10 -top-10 size-44 rounded-full blur-3xl", style.glow)} />
      <div className={cn("pointer-events-none absolute -right-10 -bottom-10 size-36 rounded-full blur-3xl", style.glow)} />

      <div className="relative z-10 flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-4 min-w-0">
          <div className={cn("flex size-12 sm:size-14 shrink-0 items-center justify-center rounded-2xl shadow-lg", style.iconBox)}>
            <BannerIcon className="size-6 sm:size-7" />
          </div>

          <div className="space-y-1.5 min-w-0 text-right">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-bold shadow-2xs", style.badge)}>
                <Sparkles className="size-3" />
                {banner.badgeText}
              </span>
            </div>
            <h2 className="text-base sm:text-xl font-extrabold text-foreground leading-snug">
              {banner.title}
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-3xl">
              {banner.description}
            </p>
            {banner.secondaryNote && (
              <p className={cn("text-[11px] sm:text-xs font-semibold pt-0.5", style.note)}>
                {banner.secondaryNote}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0 w-full md:w-auto">
          {isExternal ? (
            <a href={banner.buttonUrl} target="_blank" rel="noopener noreferrer" className="block w-full md:w-auto">
              {ctaButton}
            </a>
          ) : (
            <Link href={banner.buttonUrl} className="block w-full md:w-auto">
              {ctaButton}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
