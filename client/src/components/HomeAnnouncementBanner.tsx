import type { CSSProperties } from "react";
import { Link } from "wouter";
import { ArrowLeft, ExternalLink, Megaphone, MoonStar, Sparkles } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DEFAULT_HOME_BANNER_DIMENSIONS,
  homeBannerDimensionsSchema,
  type HomeBannerSettings,
  type HomeBannerVariant,
} from "@shared/homeBanner";

export type HomeBannerTextField = "badgeText" | "title" | "description" | "secondaryNote" | "buttonText";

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
};

export function HomeAnnouncementBanner({
  banner,
  className,
  preview = false,
  imagePreviewUrl,
  onEditText,
}: {
  banner: HomeBannerSettings;
  className?: string;
  preview?: boolean;
  imagePreviewUrl?: string;
  onEditText?: (field: HomeBannerTextField) => void;
}) {
  if (!banner.enabled) return null;
  const { widthPx, minHeightPx, mobileMinHeightPx, maxHeightPx, radiusPx } =
    homeBannerDimensionsSchema.safeParse(banner.dimensions).data ?? DEFAULT_HOME_BANNER_DIMENSIONS;
  const style = VARIANT_STYLES[banner.variant] ?? VARIANT_STYLES.emerald;
  const isExternal = /^https?:\/\//i.test(banner.buttonUrl.trim());
  const BannerIcon =
    banner.variant === "rose" || banner.variant === "amber" ? Megaphone : banner.variant === "emerald" ? MoonStar : Sparkles;
  const image = banner.image;
  const fontSizes = banner.fontSizes;
  const minimumHeight = maxHeightPx ? Math.min(minHeightPx, maxHeightPx) : minHeightPx;
  const hasResponsiveMobileHeight = mobileMinHeightPx !== undefined && mobileMinHeightPx > 0;
  const hasResponsiveDesktopHeight = mobileMinHeightPx !== undefined && minimumHeight > 0;
  const hasExplicitHeight = Boolean(maxHeightPx || hasResponsiveMobileHeight || hasResponsiveDesktopHeight);
  const responsiveHeight = mobileMinHeightPx === undefined ? undefined : {
    "--banner-mobile-height": `${mobileMinHeightPx}px`,
    "--banner-desktop-height": `${minimumHeight}px`,
  } as CSSProperties;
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
    (!preview || onEditText) && "cursor-pointer",
  );
  const ctaContent = (
    <>
      <span className="min-w-0 wrap-anywhere" style={{ fontSize: fontSizes?.buttonText }}>{banner.buttonText}</span>
      {isExternal ? <ExternalLink aria-hidden="true" /> : <ArrowLeft aria-hidden="true" />}
    </>
  );

  return (
    <div
      dir="rtl"
      data-home-banner
      className={cn(
        "@container relative isolate mx-auto grid w-full overflow-hidden border shadow-sm",
        style.wrapper,
        imageSrc && "shadow-md",
        responsiveHeight && (
          maxHeightPx
            ? "min-h-(--banner-mobile-height) md:min-h-(--banner-desktop-height)"
            : cn(
                hasResponsiveMobileHeight ? "max-md:h-(--banner-mobile-height)" : "max-md:h-auto",
                hasResponsiveDesktopHeight ? "md:h-(--banner-desktop-height)" : "md:h-auto",
              )
        ),
        className,
      )}
      style={{
        maxWidth: widthPx,
        minHeight: responsiveHeight ? undefined : minimumHeight || undefined,
        maxHeight: maxHeightPx || undefined,
        borderRadius: radiusPx,
        ...responsiveHeight,
      }}
    >
      {isCover ? (
        <>
          <div className="absolute inset-0 bg-slate-950">{bannerArt}</div>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-linear-to-l from-slate-950/95 via-slate-950/80 to-slate-950/65 @2xl:to-slate-950/30" />
        </>
      ) : (
        <div aria-hidden="true" className={cn("pointer-events-none absolute -end-10 -top-10 size-48 rounded-full blur-3xl", style.glow)} />
      )}

      <div className={cn("relative", hasExplicitHeight && "min-h-0 overflow-y-auto", isSide ? "grid @2xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" : "flex flex-col")}>
        <div className={cn(
          "flex min-w-0 flex-1 flex-col items-start gap-5 p-5 @lg:p-7",
          minHeightPx > 0 && (responsiveHeight ? "md:justify-center" : "justify-center"),
          Boolean(mobileMinHeightPx) && "max-md:justify-center",
          !imageSrc && "@2xl:flex-row @2xl:items-center @2xl:justify-between",
          isCover && "justify-center @lg:p-8 @2xl:p-10 @2xl:pe-[24%]",
          isCover && (responsiveHeight
            ? cn(!mobileMinHeightPx && "max-md:min-h-64", !minHeightPx && "md:min-h-64 md:@2xl:min-h-76")
            : !minHeightPx && "min-h-64 @2xl:min-h-76"),
        )}>
          <div className="flex min-w-0 items-start gap-3 @lg:gap-4">
            {!imageSrc && (
              <div className={cn("flex size-11 shrink-0 items-center justify-center rounded-2xl shadow-lg @lg:size-14", style.iconBox)}>
                <BannerIcon className="size-5 @lg:size-7" aria-hidden="true" />
              </div>
            )}

            <div className={cn("min-w-0 space-y-2 text-right", isCover && "max-w-xl")}>
              <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold", style.badge)}>
                <Sparkles className="size-3 shrink-0" aria-hidden="true" />
                {onEditText ? (
                  <button
                    type="button"
                    title="اضغط لتعديل نص الشارة"
                    className="cursor-pointer rounded wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-white"
                    style={{ fontSize: fontSizes?.badgeText }}
                    onClick={() => onEditText("badgeText")}
                  >
                    {banner.badgeText}
                  </button>
                ) : (
                  <span className="wrap-anywhere" style={{ fontSize: fontSizes?.badgeText }}>{banner.badgeText}</span>
                )}
              </span>
              <h2 className={cn(
                "wrap-anywhere text-lg font-extrabold leading-tight text-foreground @lg:text-xl",
                imageSrc && "text-2xl @lg:text-3xl",
                isCover && "text-white",
              )} style={{ fontSize: fontSizes?.title }}>
                {onEditText ? (
                  <button
                    type="button"
                    title="اضغط لتعديل العنوان"
                    className="cursor-pointer rounded-md text-start transition hover:outline-1 hover:outline-dashed hover:outline-current/40 focus-visible:outline-2 focus-visible:outline-primary"
                    onClick={() => onEditText("title")}
                  >
                    {banner.title}
                  </button>
                ) : banner.title}
              </h2>
              <p className={cn(
                "text-sm leading-relaxed whitespace-pre-line wrap-anywhere text-muted-foreground",
                isCover && "text-slate-100 @lg:text-base",
              )} style={{ fontSize: fontSizes?.description }}>
                {onEditText ? (
                  <button
                    type="button"
                    title="اضغط لتعديل الوصف"
                    className="cursor-pointer rounded-md whitespace-pre-line text-start transition hover:outline-1 hover:outline-dashed hover:outline-current/40 focus-visible:outline-2 focus-visible:outline-primary"
                    onClick={() => onEditText("description")}
                  >
                    {banner.description}
                  </button>
                ) : banner.description}
              </p>
              {banner.secondaryNote && (
                <p className={cn("text-xs font-semibold leading-relaxed wrap-anywhere", style.note, isCover && "text-slate-200 dark:text-slate-200")} style={{ fontSize: fontSizes?.secondaryNote }}>
                  {onEditText ? (
                    <button
                      type="button"
                      title="اضغط لتعديل الملاحظة"
                      className="cursor-pointer rounded text-start hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                      onClick={() => onEditText("secondaryNote")}
                    >
                      {banner.secondaryNote}
                    </button>
                  ) : banner.secondaryNote}
                </p>
              )}
            </div>
          </div>

          <div className="w-full shrink-0 @sm:w-auto @2xl:max-w-60">
            {onEditText ? (
              <button type="button" className={ctaClass} onClick={() => onEditText("buttonText")}>{ctaContent}</button>
            ) : preview ? (
              <span className={ctaClass}>{ctaContent}</span>
            ) : isExternal ? (
              <a href={banner.buttonUrl} target="_blank" rel="noopener noreferrer" className={ctaClass}>{ctaContent}</a>
            ) : (
              <Link href={banner.buttonUrl} className={ctaClass}>{ctaContent}</Link>
            )}
          </div>
        </div>
        {isSide && (
          <div className={cn(
            "relative order-first aspect-2/1 overflow-hidden bg-muted/70 @2xl:order-last @2xl:aspect-auto",
            hasResponsiveMobileHeight ? "max-md:min-h-0" : "min-h-36",
            minHeightPx ? "@2xl:min-h-0" : "@2xl:min-h-64",
          )}>
            {bannerArt}
          </div>
        )}
      </div>
    </div>
  );
}
