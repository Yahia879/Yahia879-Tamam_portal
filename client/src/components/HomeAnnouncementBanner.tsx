import type { CSSProperties } from "react";
import { Link } from "wouter";
import { ArrowLeft, ExternalLink, Megaphone, MoonStar, Sparkles } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DEFAULT_HOME_BANNER_CUSTOM_COLOR,
  DEFAULT_HOME_BANNER_DIMENSIONS,
  homeBannerCustomColorSchema,
  homeBannerDimensionsSchema,
  type HomeBannerSettings,
  type HomeBannerVariant,
} from "@shared/homeBanner";

export type HomeBannerTextField = "badgeText" | "title" | "description" | "secondaryNote" | "buttonText";

function getContrastTextColor(hex: string): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#ffffff";
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.62 ? "#0f172a" : "#ffffff";
}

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
  navy: {
    wrapper:
      "border-blue-300/80 bg-gradient-to-l from-sky-50/95 via-blue-50/75 to-white dark:border-blue-800/70 dark:from-blue-950/60 dark:via-sky-950/35 dark:to-card",
    glow: "bg-blue-500/20",
    iconBox: "bg-gradient-to-br from-blue-800 to-sky-700 text-white shadow-blue-800/25",
    badge: "bg-blue-800 text-white",
    button: "bg-blue-800 hover:bg-blue-900 text-white shadow-blue-800/20",
    note: "text-blue-900/85 dark:text-sky-300/90",
  },
  purple: {
    wrapper:
      "border-purple-300/85 bg-gradient-to-l from-purple-50/95 via-fuchsia-50/70 to-white dark:border-purple-800/70 dark:from-purple-950/55 dark:via-fuchsia-950/35 dark:to-card",
    glow: "bg-purple-400/20",
    iconBox: "bg-gradient-to-br from-purple-600 to-violet-700 text-white shadow-purple-600/25",
    badge: "bg-purple-700 text-white",
    button: "bg-purple-700 hover:bg-purple-800 text-white shadow-purple-600/20",
    note: "text-purple-900/85 dark:text-purple-300/90",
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
  custom: {
    wrapper: "",
    glow: "",
    iconBox: "",
    badge: "",
    button: "hover:brightness-95 transition-[filter]",
    note: "",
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
  const isCustom = banner.variant === "custom";
  const customHex = isCustom
    ? (homeBannerCustomColorSchema.safeParse(banner.customColor).data ?? DEFAULT_HOME_BANNER_CUSTOM_COLOR)
    : undefined;
  const customContrast = customHex ? getContrastTextColor(customHex) : undefined;
  const style = VARIANT_STYLES[banner.variant] ?? VARIANT_STYLES.emerald;
  const isExternal = /^https?:\/\//i.test(banner.buttonUrl.trim());
  const BannerIcon =
    banner.variant === "rose" ? Megaphone : banner.variant === "emerald" ? MoonStar : Sparkles;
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

  const resolvedHeight = banner.bannerHeight ?? HOME_BANNER_HEIGHT_RANGE.default;
  const resolvedWidth = banner.bannerWidth ?? HOME_BANNER_WIDTH_RANGE.default;
  const resolvedRadius = banner.borderRadius ?? HOME_BANNER_RADIUS_RANGE.default;

  return (
    <div
      dir="rtl"
      data-home-banner
      className={`${cn(
        "@container relative isolate mx-auto grid w-full overflow-hidden border bg-white dark:bg-card shadow-sm",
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
      )} ${style.wrapper}`}
      style={{
        maxWidth: widthPx,
        minHeight: responsiveHeight ? undefined : minimumHeight || undefined,
        maxHeight: maxHeightPx || undefined,
        borderRadius: radiusPx,
        ...(customHex && {
          borderColor: `${customHex}55`,
          backgroundImage: `linear-gradient(to left, ${customHex}18, ${customHex}08 55%, transparent)`,
        }),
        ...responsiveHeight,
      }}
    >
      {isCover ? (
        <>
          <div className="absolute inset-0 bg-slate-950">{bannerArt}</div>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-linear-to-l from-slate-950/95 via-slate-950/80 to-slate-950/65 @2xl:to-slate-950/30" />
        </>
      ) : (
        <div
          aria-hidden="true"
          className={cn("pointer-events-none absolute -end-10 -top-10 size-48 rounded-full blur-3xl", style.glow)}
          style={customHex ? { backgroundColor: `${customHex}33` } : undefined}
        />
      )}

      <div className={cn("relative", hasExplicitHeight && "min-h-0 overflow-y-auto", isSide ? "grid @2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]" : "flex flex-col")}>
        <div className={cn(
          "flex min-w-0 flex-1 flex-col items-start gap-3.5 p-4 @lg:gap-4 @lg:px-6 @lg:py-5",
          minHeightPx > 0 && (responsiveHeight ? "md:justify-center" : "justify-center"),
          Boolean(mobileMinHeightPx) && "max-md:justify-center",
          !imageSrc && "@2xl:flex-row @2xl:items-center @2xl:justify-between",
          isCover && "justify-center @lg:px-7 @lg:py-6 @2xl:px-8 @2xl:py-6 @2xl:pe-[22%]",
          isCover && (responsiveHeight
            ? cn(!mobileMinHeightPx && "max-md:min-h-48", !minHeightPx && "md:min-h-48 md:@2xl:min-h-52")
            : !minHeightPx && "min-h-48 @2xl:min-h-52"),
        )}>
          <div className="flex min-w-0 items-start gap-3 @lg:gap-3.5">
            {!imageSrc && (
              <div
                className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl shadow-lg @lg:size-12", style.iconBox)}
                style={customHex ? { backgroundColor: customHex, color: customContrast, boxShadow: `0 10px 20px -6px ${customHex}55` } : undefined}
              >
                <BannerIcon className="size-5 @lg:size-6" aria-hidden="true" />
              </div>
            )}

            <div className={cn("min-w-0 space-y-1.5 text-right", isCover && "max-w-xl")}>
              <span
                className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold", style.badge)}
                style={customHex ? { backgroundColor: customHex, color: customContrast } : undefined}
              >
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
                "wrap-anywhere text-lg font-extrabold leading-snug text-foreground @lg:text-xl",
                imageSrc && "text-xl @lg:text-2xl",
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
                <p
                  className={cn("text-xs font-semibold leading-relaxed wrap-anywhere", style.note, isCover && "text-slate-200 dark:text-slate-200")}
                  style={{ fontSize: fontSizes?.secondaryNote, ...(!isCover && customHex ? { color: customHex } : {}) }}
                >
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
              <button
                type="button"
                className={ctaClass}
                style={customHex ? { backgroundColor: customHex, color: customContrast, boxShadow: `0 6px 16px -4px ${customHex}44` } : undefined}
                onClick={() => onEditText("buttonText")}
              >
                {ctaContent}
              </button>
            ) : preview ? (
              <span
                className={ctaClass}
                style={customHex ? { backgroundColor: customHex, color: customContrast, boxShadow: `0 6px 16px -4px ${customHex}44` } : undefined}
              >
                {ctaContent}
              </span>
            ) : isExternal ? (
              <a
                href={banner.buttonUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={ctaClass}
                style={customHex ? { backgroundColor: customHex, color: customContrast, boxShadow: `0 6px 16px -4px ${customHex}44` } : undefined}
              >
                {ctaContent}
              </a>
            ) : (
              <Link
                href={banner.buttonUrl}
                className={ctaClass}
                style={customHex ? { backgroundColor: customHex, color: customContrast, boxShadow: `0 6px 16px -4px ${customHex}44` } : undefined}
              >
                {ctaContent}
              </Link>
            )}
          </div>
        </div>
        {isSide && (
          <div className={cn(
            "relative order-first aspect-[16/7] overflow-hidden bg-muted/70 @2xl:order-last @2xl:aspect-auto @2xl:h-full",
            hasResponsiveMobileHeight ? "max-md:min-h-0" : "min-h-32",
            minHeightPx ? "@2xl:min-h-0" : "@2xl:min-h-44",
          )}>
            {bannerArt}
          </div>
        )}
      </div>
    </div>
  );
}
