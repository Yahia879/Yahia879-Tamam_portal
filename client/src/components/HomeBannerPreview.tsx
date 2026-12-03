import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { useTheme } from "@/contexts/ThemeContext";
import type { HomeBannerTextField } from "@/components/HomeAnnouncementBanner";
import { LandingPageContent } from "@/pages/LandingPage";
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
    const observer = new ResizeObserver(measure);
    observer.observe(element, { box: "border-box" });
    return () => {
      frame.viewport.cancelAnimationFrame(raf);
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

  const scale = Math.min(1, (availableWidth ?? width) / width);
  return (
    <div ref={containerRef}>
      <div
        className="relative mx-auto max-w-full overflow-hidden rounded-xl bg-background shadow-sm ring-1 ring-border"
        style={{ width: width * scale, height: height * scale }}
      >
        <iframe
          title="معاينة الصفحة الرئيسية"
          srcDoc={PREVIEW_DOCUMENT}
          onLoad={initializeFrame}
          className="absolute left-0 top-0 block max-w-none origin-top-left border-0"
          style={{ width, height, transform: `scale(${scale})` }}
        />
        {frame && createPortal(
          <LandingPageContent preview={{ banner, imageUrl, viewport: frame.viewport, onEditText }} />,
          frame.body,
        )}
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
