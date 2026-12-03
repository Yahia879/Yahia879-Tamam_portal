import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { Battery, Signal, Wifi } from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import type { HomeBannerTextField } from "@/components/HomeAnnouncementBanner";
import { LandingPageContent } from "@/pages/LandingPage";
import { cn } from "@/lib/utils";
import type { HomeBannerSettings } from "@shared/homeBanner";

const PREVIEW_DOCUMENT = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body></body></html>';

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

  useEffect(() => {
    const element = frame?.body.querySelector<HTMLElement>("[data-home-banner]");
    if (!element || !frame) return;
    const measure = () => setBannerSize({ width: element.offsetWidth, height: element.offsetHeight });
    const centerBanner = () => {
      const top = element.getBoundingClientRect().top + frame.viewport.scrollY - 28;
      frame.viewport.scrollTo({ top: Math.max(0, top), behavior: "auto" });
    };
    measure();
    const raf = frame.viewport.requestAnimationFrame(centerBanner);
    const settleTimer = window.setTimeout(centerBanner, 320);
    const observer = new ResizeObserver(measure);
    observer.observe(element, { box: "border-box" });
    return () => {
      frame.viewport.cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      observer.disconnect();
    };
  }, [frame, banner.enabled, width, height, banner.image?.layout]);

  function initializeFrame(event: SyntheticEvent<HTMLIFrameElement>) {
    const { contentDocument, contentWindow } = event.currentTarget;
    if (!contentDocument || !contentWindow) return;
    // Keep the landing page's CSS while giving it an independent viewport.
    document.head.querySelectorAll("style, link[rel='stylesheet']").forEach(stylesheet => {
      contentDocument.head.append(contentDocument.importNode(stylesheet, true));
    });
    const scrollbarStyle = contentDocument.createElement("style");
    scrollbarStyle.textContent = "html { scrollbar-width: none; } html::-webkit-scrollbar { display: none; }";
    contentDocument.head.append(scrollbarStyle);
    const root = contentDocument.documentElement;
    root.className = document.documentElement.className;
    root.style.cssText = document.documentElement.style.cssText;
    setFrame({ body: contentDocument.body, viewport: contentWindow });
  }

  const containerWidth = availableWidth ?? (isMobile ? 375 : width);
  const mobileOuterWidth = Math.min(365, containerWidth);
  const mobileScreenWidth = Math.max(240, mobileOuterWidth - 20);
  const desktopOuterWidth = containerWidth;

  const screenWidth = isMobile ? mobileScreenWidth : desktopOuterWidth;
  const scale = Math.min(1, screenWidth / width);
  const screenHeight = isMobile ? Math.min(580, Math.round(height * scale)) : Math.round(height * scale);
  const iframeRenderedHeight = Math.round(screenHeight / scale);

  return (
    <div ref={containerRef} className="w-full">
      <div
        className={cn(
          "mx-auto flex flex-col overflow-hidden bg-background transition-all duration-500 ease-out select-none",
          isMobile
            ? "rounded-[50px] border-[10px] border-slate-900 dark:border-zinc-800 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.5),0_0_0_2px_rgba(255,255,255,0.08)] ring-1 ring-black/20"
            : "rounded-xl border border-border shadow-sm",
        )}
        style={{
          width: isMobile ? mobileOuterWidth : desktopOuterWidth,
          maxWidth: "100%",
        }}
      >
        {/* شريط حالة هاتف iPhone 14 Pro Max مع الجزيرة التفاعلية (Dynamic Island) */}
        <div
          aria-hidden={!isMobile}
          className={cn(
            "shrink-0 overflow-hidden bg-background/95 backdrop-blur z-20 select-none transition-all duration-500 ease-out",
            isMobile
              ? "max-h-14 opacity-100 pt-3 px-5 pb-2 border-b border-border/30"
              : "max-h-0 opacity-0 pt-0 px-5 pb-0 border-b-0 pointer-events-none",
          )}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-foreground">
            <span className="font-semibold tracking-tight text-xs">9:41</span>
            {/* Dynamic Island */}
            <div className="w-24 h-5.5 bg-black dark:bg-zinc-900 rounded-full flex items-center justify-end px-2.5 gap-1.5 shadow-inner">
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
          className="relative overflow-hidden bg-background transition-all duration-500 ease-out"
          style={{ width: screenWidth, height: screenHeight }}
        >
          <iframe
            title="معاينة الصفحة الرئيسية"
            srcDoc={PREVIEW_DOCUMENT}
            onLoad={initializeFrame}
            className="absolute left-0 top-0 block max-w-none origin-top-left border-0 transition-[width,height,transform] duration-500 ease-out"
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
            "shrink-0 overflow-hidden bg-background/95 backdrop-blur flex justify-center transition-all duration-500 ease-out",
            isMobile
              ? "max-h-8 opacity-100 pb-2.5 pt-1.5 border-t border-border/30"
              : "max-h-0 opacity-0 py-0 border-t-0 pointer-events-none",
          )}
        >
          <div className="w-32 h-1 bg-foreground/20 rounded-full mx-auto" />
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
