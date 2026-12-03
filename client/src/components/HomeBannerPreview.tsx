import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { Battery, Signal, Wifi } from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import type { HomeBannerTextField } from "@/components/HomeAnnouncementBanner";
import { LandingPageContent } from "@/pages/LandingPage";
import { cn } from "@/lib/utils";
import type { HomeBannerSettings } from "@shared/homeBanner";

const PREVIEW_DOCUMENT = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body></body></html>';

const PREVIEW_FRAME_STYLES = `
  html {
    scrollbar-width: none;
    scroll-behavior: auto !important;
  }
  html::-webkit-scrollbar {
    display: none;
  }
  body > div > header {
    position: absolute !important;
    background: transparent !important;
    border-bottom-color: transparent !important;
    box-shadow: none !important;
    backdrop-filter: none !important;
  }
  body > div > section:first-of-type {
    overflow: visible !important;
  }
  body > div > section:first-of-type::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -3px;
    height: 7px;
    background: var(--background);
    z-index: 15;
    pointer-events: none;
  }
`;

export function HomeBannerPreview({ banner, imageUrl, width, height, onEditText }: {
  banner: HomeBannerSettings;
  imageUrl?: string;
  width: number;
  height: number;
  onEditText?: (field: HomeBannerTextField) => void;
}) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState<number>();
  const [frame, setFrame] = useState<{ body: HTMLElement; viewport: Window }>();
  const [bannerSize, setBannerSize] = useState<{ width: number; height: number }>();

  const isMobile = width < 600;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => setAvailableWidth(container.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    frame?.body.ownerDocument.documentElement.classList.toggle("dark", theme === "dark");
  }, [frame, theme]);

  const containerWidth = availableWidth ?? (isMobile ? 375 : width);
  const mobileOuterWidth = Math.min(365, containerWidth);
  const mobileScreenWidth = Math.max(240, mobileOuterWidth - 20);
  const desktopOuterWidth = containerWidth;

  const screenWidth = isMobile ? mobileScreenWidth : Math.max(240, desktopOuterWidth - 2);
  const scale = Math.min(1, screenWidth / width);
  const screenHeight = isMobile ? Math.min(560, Math.round(height * scale)) : Math.round(height * scale);
  const iframeRenderedHeight = Math.round(screenHeight / scale);

  useEffect(() => {
    const element = frame?.body.querySelector<HTMLElement>("[data-home-banner]");
    if (!element || !frame) return;
    const measure = () => setBannerSize({ width: element.offsetWidth, height: element.offsetHeight });
    const centerBanner = () => {
      const bannerRect = element.getBoundingClientRect();
      const bannerTop = bannerRect.top + frame.viewport.scrollY;
      const offset = isMobile
        ? Math.max(24, Math.min(96, Math.round((iframeRenderedHeight - bannerRect.height) / 2)))
        : 32;
      const targetTop = Math.max(0, Math.round(bannerTop - offset));
      frame.viewport.scrollTo(0, targetTop);
    };
    measure();
    const raf = frame.viewport.requestAnimationFrame(centerBanner);
    const t1 = window.setTimeout(centerBanner, 80);
    const t2 = window.setTimeout(centerBanner, 260);
    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(element, { box: "border-box" });
    return () => {
      frame.viewport.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      observer.disconnect();
    };
  }, [frame, banner.enabled, width, height, isMobile, iframeRenderedHeight, banner.image?.layout]);

  function initializeFrame(event: SyntheticEvent<HTMLIFrameElement>) {
    const { contentDocument, contentWindow } = event.currentTarget;
    if (!contentDocument || !contentWindow) return;
    // Keep the landing page's CSS while giving it an independent viewport.
    document.head.querySelectorAll("style, link[rel='stylesheet']").forEach(stylesheet => {
      contentDocument.head.append(contentDocument.importNode(stylesheet, true));
    });
    const previewStyle = contentDocument.createElement("style");
    previewStyle.textContent = PREVIEW_FRAME_STYLES;
    contentDocument.head.append(previewStyle);
    const root = contentDocument.documentElement;
    root.className = document.documentElement.className;
    root.style.cssText = document.documentElement.style.cssText;
    setFrame({ body: contentDocument.body, viewport: contentWindow });
  }

  return (
    <div ref={containerRef} className="w-full">
      <div
        className={cn(
          "mx-auto transition-all duration-500 ease-out",
          isMobile
            ? "drop-shadow-[0_22px_32px_rgba(15,23,42,0.28)]"
            : "drop-shadow-xs",
        )}
        style={{
          width: isMobile ? mobileOuterWidth : desktopOuterWidth,
          maxWidth: "100%",
        }}
      >
        <div
          className={cn(
            "flex flex-col transition-all duration-500 ease-out select-none",
            isMobile
              ? "rounded-[50px] bg-slate-900 dark:bg-zinc-800 p-[10px]"
              : "rounded-xl bg-border p-px",
          )}
          style={{
            clipPath: isMobile ? "inset(0 round 50px)" : "inset(0 round 12px)",
          }}
        >
          <div
            className={cn(
              "flex flex-col overflow-hidden bg-background transition-all duration-500 ease-out",
              isMobile ? "rounded-[40px]" : "rounded-[11px]",
            )}
            style={{
              clipPath: isMobile ? "inset(0 round 40px)" : "inset(0 round 11px)",
            }}
          >
            {/* شريط حالة هاتف iPhone 14 Pro Max مع الجزيرة التفاعلية (Dynamic Island) */}
            <div
              dir="ltr"
              aria-hidden={!isMobile}
              className={cn(
                "shrink-0 overflow-hidden bg-background z-20 select-none transition-all duration-500 ease-out",
                isMobile
                  ? "max-h-14 opacity-100 pt-3.5 px-7 pb-2"
                  : "max-h-0 opacity-0 pt-0 px-7 pb-0 pointer-events-none",
              )}
            >
              <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                <span className="font-semibold tracking-tight text-xs tabular-nums">9:41</span>
                {/* Dynamic Island */}
                <div className="w-24 h-5.5 bg-black dark:bg-zinc-950 rounded-full flex items-center justify-end px-2.5 gap-1.5 shadow-inner">
                  <div className="w-2 h-2 rounded-full bg-slate-900/90 border border-slate-800" />
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500/80 animate-pulse" />
                </div>
                <div className="flex items-center gap-1.5 text-foreground/80">
                  <Signal className="w-3.5 h-3.5" />
                  <Wifi className="w-3.5 h-3.5" />
                  <Battery className="w-4 h-4" />
                </div>
              </div>
            </div>

            {/* مساحة شاشة المعاينة */}
            <div
              className="relative overflow-hidden bg-background transition-[width,height] duration-500 ease-out"
              style={{ width: screenWidth, height: screenHeight }}
            >
              <iframe
                title="معاينة الصفحة الرئيسية"
                srcDoc={PREVIEW_DOCUMENT}
                onLoad={initializeFrame}
                className="absolute left-0 top-0 block max-w-none origin-top-left border-0"
                style={{ width, height: iframeRenderedHeight, transform: `scale(${scale})` }}
              />
              {frame && createPortal(
                <LandingPageContent preview={{ banner, imageUrl, viewport: frame.viewport, onEditText }} />,
                frame.body,
              )}
            </div>

            {/* شريط السحب السفلي لهواتف iPhone (Home Indicator) */}
            <div
              aria-hidden={!isMobile}
              className={cn(
                "shrink-0 overflow-hidden bg-background flex justify-center transition-all duration-500 ease-out",
                isMobile
                  ? "max-h-8 opacity-100 pb-2.5 pt-2"
                  : "max-h-0 opacity-0 py-0 pointer-events-none",
              )}
            >
              <div className="w-32 h-1 bg-foreground/25 rounded-full mx-auto" />
            </div>
          </div>
        </div>
      </div>

      {banner.enabled && bannerSize && (
        <div className="mt-3 flex items-center justify-center">
          <span className="inline-flex items-center gap-2 rounded-full border bg-background/90 px-3 py-1 text-xs text-muted-foreground shadow-2xs">
            <span>العرض <bdi className="font-semibold text-foreground tabular-nums">{bannerSize.width}</bdi> بكسل</span>
            <span aria-hidden="true" className="text-border">·</span>
            <span>الارتفاع <bdi className="font-semibold text-foreground tabular-nums">{bannerSize.height}</bdi> بكسل</span>
          </span>
        </div>
      )}
    </div>
  );
}
