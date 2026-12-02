import { Link } from "wouter";
import { ArrowLeft, ExternalLink, Megaphone, MoonStar, Sparkles } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DEFAULT_HOME_BANNER_CUSTOM_COLOR,
  HOME_BANNER_HEIGHT_RANGE,
  HOME_BANNER_RADIUS_RANGE,
  HOME_BANNER_WIDTH_RANGE,
  getHexContrastColor,
  normalizeHexColor,
  type HomeBannerSettings,
  type HomeBannerVariant,
} from "@shared/homeBanner";

type PresetHomeBannerVariant = Exclude<HomeBannerVariant, "custom">;

const VARIANT_STYLES: Record<
  PresetHomeBannerVariant,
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
    badge: "bg-emerald-700 text-white",
    button: "bg-emerald-700 hover:bg-emerald-800 text-white shadow-emerald-600/20",
    note: "text-emerald-800/85 dark:text-emerald-300/90",
  },
  teal: {
    wrapper:
      "border-teal-200/80 bg-gradient-to-l from-teal-50/95 via-cyan-50/75 to-white dark:border-teal-800/70 dark:from-teal-950/55 dark:via-cyan-950/35 dark:to-card",
    glow: "bg-teal-400/20",
    iconBox: "bg-gradient-to-br from-teal-600 to-cyan-700 text-white shadow-teal-600/25",
    badge: "bg-teal-700 text-white",
    button: "bg-teal-700 hover:bg-teal-800 text-white shadow-teal-600/20",
    note: "text-teal-800/85 dark:text-teal-300/90",
  },
  amber: {
    wrapper:
      "border-amber-300/85 bg-gradient-to-l from-amber-50/95 via-orange-50/70 to-white dark:border-amber-800/70 dark:from-amber-950/50 dark:via-orange-950/30 dark:to-card",
    glow: "bg-amber-400/25",
    iconBox: "bg-gradient-to-br from-amber-600 to-orange-600 text-white shadow-amber-600/25",
    badge: "bg-amber-700 text-white",
    button: "bg-amber-700 hover:bg-amber-800 text-white shadow-amber-600/20",
    note: "text-amber-900/85 dark:text-amber-300/90",
  },
  rose: {
    wrapper:
      "border-rose-300/85 bg-gradient-to-l from-rose-50/95 via-red-50/70 to-white dark:border-rose-800/70 dark:from-rose-950/50 dark:via-red-950/30 dark:to-card",
    glow: "bg-rose-400/20",
    iconBox: "bg-gradient-to-br from-rose-600 to-red-600 text-white shadow-rose-600/25",
    badge: "bg-rose-700 text-white",
    button: "bg-rose-700 hover:bg-rose-800 text-white shadow-rose-600/20",
    note: "text-rose-900/85 dark:text-rose-300/90",
  },
  navy: {
    wrapper:
      "border-blue-300/80 bg-gradient-to-l from-blue-50/95 via-sky-50/75 to-white dark:border-blue-800/70 dark:from-blue-950/55 dark:via-slate-900/40 dark:to-card",
    glow: "bg-blue-500/20",
    iconBox: "bg-gradient-to-br from-blue-800 to-blue-950 text-white shadow-blue-900/25",
    badge: "bg-blue-900 text-white",
    button: "bg-blue-900 hover:bg-blue-950 text-white shadow-blue-900/20",
    note: "text-blue-900/85 dark:text-blue-300/90",
  },
  mauve: {
    wrapper:
      "border-fuchsia-300/80 bg-gradient-to-l from-fuchsia-50/95 via-purple-50/75 to-white dark:border-fuchsia-800/70 dark:from-fuchsia-950/50 dark:via-purple-950/35 dark:to-card",
    glow: "bg-fuchsia-500/20",
    iconBox: "bg-gradient-to-br from-fuchsia-800 to-purple-900 text-white shadow-fuchsia-900/25",
    badge: "bg-fuchsia-900 text-white",
    button: "bg-fuchsia-900 hover:bg-fuchsia-950 text-white shadow-fuchsia-900/20",
    note: "text-fuchsia-900/85 dark:text-fuchsia-300/90",
  },
};

export function HomeAnnouncementBanner({
  banner,
  className,
  preview = false,
  imagePreviewUrl,
}: {
  banner: HomeBannerSettings;
  className?: string;
  preview?: boolean;
  imagePreviewUrl?: string;
}) {
  if (!banner.enabled) return null;
  const customHex = banner.variant === "custom"
    ? normalizeHexColor(banner.customColor) ?? DEFAULT_HOME_BANNER_CUSTOM_COLOR
    : null;
  const customContrastText = customHex ? getHexContrastColor(customHex) : undefined;
  const style = banner.variant === "custom"
    ? {
        wrapper: "bg-white dark:bg-card",
        glow: "",
        iconBox: "",
        badge: "",
        button: "hover:opacity-90 transition-opacity",
        note: "text-foreground/85 dark:text-slate-200",
      }
    : VARIANT_STYLES[banner.variant] ?? VARIANT_STYLES.emerald;
  const solidAccentStyle = customHex
    ? { backgroundColor: customHex, color: customContrastText }
    : undefined;
  const isExternal = /^https?:\/\//i.test(banner.buttonUrl.trim());
  const BannerIcon =
    banner.variant === "rose" || banner.variant === "amber" ? Megaphone : banner.variant === "emerald" ? MoonStar : Sparkles;
  const image = banner.image;
  const imageSrc = image ? (imagePreviewUrl ?? image.url) : "";
  const isCover = Boolean(imageSrc) && image?.layout === "cover";
  const isSide = Boolean(imageSrc) && image?.layout === "side";
  const bannerArt = imageSrc && image ? (
    <img
      key={imageSrc}
      src={imageSrc}
      alt={image.alt}
      loading={preview ? "eager" : "lazy"}
      decoding="async"
      className="absolute inset-0 size-full object-cover"
      style={{ objectPosition: image.focus }}
      onError={event => { event.currentTarget.hidden = true; }}
    />
  ) : null;

  const ctaClass = cn(
    buttonVariants({ size: "lg" }),
    "h-auto min-h-11 w-full @sm:w-fit max-w-full whitespace-normal rounded-xl px-5 py-2.5 text-center font-extrabold shadow-md",
    style.button,
    isCover && "ring-1 ring-white/35 focus-visible:ring-white",
    !preview && "cursor-pointer",
  );
  const ctaContent = (
    <>
      <span className="min-w-0 wrap-anywhere">{banner.buttonText}</span>
      {isExternal ? <ExternalLink aria-hidden="true" /> : <ArrowLeft aria-hidden="true" />}
    </>
  );

  const resolvedHeight = banner.bannerHeight ?? HOME_BANNER_HEIGHT_RANGE.default;
  const resolvedWidth = banner.bannerWidth ?? HOME_BANNER_WIDTH_RANGE.default;
  const resolvedRadius = banner.borderRadius ?? HOME_BANNER_RADIUS_RANGE.default;

  return (
    <div
      dir="rtl"
      style={{
        ...(customHex && !isCover
          ? {
              borderColor: `${customHex}55`,
              backgroundImage: `linear-gradient(to left, ${customHex}1f, ${customHex}0d, transparent)`,
            }
          : {}),
        maxWidth: `min(100%, ${resolvedWidth}px)`,
        borderRadius: `${resolvedRadius}px`,
        ["--banner-height" as string]: `${resolvedHeight}px`,
      }}
      className={cn(
        "@container relative isolate mx-auto w-full overflow-hidden border shadow-sm",
        style.wrapper,
        imageSrc && "shadow-md",
        className,
      )}
    >
      {isCover ? (
        <>
          <div className="absolute inset-0 bg-slate-950">{bannerArt}</div>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-linear-to-l from-slate-950/95 via-slate-950/80 to-slate-950/65 @2xl:to-slate-950/30" />
        </>
      ) : (
        <div
          aria-hidden="true"
          style={customHex ? { backgroundColor: `${customHex}33` } : undefined}
          className={cn("pointer-events-none absolute -end-10 -top-10 size-48 rounded-full blur-3xl", style.glow)}
        />
      )}

      <div className={cn("relative @2xl:min-h-[var(--banner-height)]", isSide && "grid @2xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]")}>
        <div className={cn(
          "flex min-w-0 flex-col items-start justify-center gap-3.5 p-4 @lg:px-6 @lg:py-4 @2xl:min-h-[var(--banner-height)]",
          !imageSrc && "@2xl:flex-row @2xl:items-center @2xl:justify-between",
          isCover && "@lg:px-7 @lg:py-5 @2xl:pe-[24%]",
        )}>
          <div className="flex min-w-0 items-start gap-3 @lg:gap-3.5">
            {!imageSrc && (
              <div
                style={solidAccentStyle}
                className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl shadow-lg @lg:size-12", style.iconBox)}
              >
                <BannerIcon className="size-5 @lg:size-6" aria-hidden="true" />
              </div>
            )}

            <div className={cn("min-w-0 space-y-1.5 text-right", isCover && "max-w-xl")}>
              <span
                style={solidAccentStyle}
                className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold", style.badge)}
              >
                <Sparkles className="size-3 shrink-0" aria-hidden="true" />
                <span className="wrap-anywhere">{banner.badgeText}</span>
              </span>
              <h2 className={cn(
                "wrap-anywhere text-base font-extrabold leading-snug text-foreground @lg:text-xl",
                isCover && "text-white",
              )}>
                {banner.title}
              </h2>
              <p className={cn(
                "text-xs leading-relaxed whitespace-pre-line wrap-anywhere text-muted-foreground @lg:text-sm",
                isCover && "text-slate-100",
              )}>
                {banner.description}
              </p>
              {banner.secondaryNote && (
                <p className={cn("text-xs font-semibold leading-relaxed wrap-anywhere", style.note, isCover && "text-slate-200 dark:text-slate-200")}>
                  {banner.secondaryNote}
                </p>
              )}
            </div>
          </div>

          <div className="w-full shrink-0 @sm:w-auto @2xl:max-w-60">
            {preview ? (
              <span style={solidAccentStyle} className={ctaClass}>{ctaContent}</span>
            ) : isExternal ? (
              <a style={solidAccentStyle} href={banner.buttonUrl} target="_blank" rel="noopener noreferrer" className={ctaClass}>{ctaContent}</a>
            ) : (
              <Link style={solidAccentStyle} href={banner.buttonUrl} className={ctaClass}>{ctaContent}</Link>
            )}
          </div>
        </div>
        {isSide && (
          <div className="relative order-first aspect-[5/2] min-h-32 overflow-hidden bg-muted/70 @2xl:order-last @2xl:aspect-auto @2xl:h-full @2xl:min-h-0">
            {bannerArt}
          </div>
        )}
      </div>
    </div>
  );
}
