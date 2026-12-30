import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ExternalLink, Link2, Plus, Trash2 } from "lucide-react";

export interface DisbursementAttachmentLink {
  id: string;
  name: string;
  url: string;
}

export interface DisbursementLinkItem {
  name: string;
  url: string;
  type: string;
}

export interface RawAttachmentItem {
  name: string;
  url: string;
  type?: string;
  link?: string;
}

const METADATA_ATTACHMENT_NAMES = new Set([
  "custom_supplier_info",
  "linked_request_info",
  "general_account_coverage",
]);

function generateLinkId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyDisbursementLink(): DisbursementAttachmentLink {
  return { id: generateLinkId(), name: "", url: "" };
}

export function normalizeDisbursementUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

function parseRawAttachments(attachmentsJson?: string | unknown[] | null): RawAttachmentItem[] {
  if (!attachmentsJson) return [];
  try {
    const parsed = typeof attachmentsJson === "string" ? JSON.parse(attachmentsJson) : attachmentsJson;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isLinkAttachment(item: RawAttachmentItem | null | undefined): boolean {
  if (!item || METADATA_ATTACHMENT_NAMES.has(item.name) || item.type === "metadata") {
    return false;
  }
  const urlStr = String(item.url || item.link || "").trim();
  if (!urlStr) return false;
  return (
    item.type === "link" ||
    urlStr.startsWith("http://") ||
    urlStr.startsWith("https://") ||
    urlStr.startsWith("/") ||
    urlStr.includes(".")
  );
}

function parseEmbeddedMetadata(raw: RawAttachmentItem[]): Record<string, any>[] {
  const results: Record<string, any>[] = [];
  for (const name of ["custom_supplier_info", "linked_request_info"]) {
    const found = raw.find((item) => item?.name === name && item.url);
    if (!found) continue;
    try {
      const parsed = typeof found.url === "string" ? JSON.parse(found.url) : found.url;
      if (parsed && typeof parsed === "object") {
        results.push(parsed);
      }
    } catch {
      // ignore malformed legacy metadata
    }
  }
  return results;
}

export function extractDisbursementLinks(attachmentsJson?: string | unknown[] | null): DisbursementLinkItem[] {
  const raw = parseRawAttachments(attachmentsJson);
  const links: DisbursementLinkItem[] = [];

  const pushUnique = (name: string, rawUrl: string, type = "link") => {
    const fullUrl = normalizeDisbursementUrl(rawUrl);
    if (!fullUrl || links.some((existing) => existing.url === fullUrl)) return;
    links.push({
      name: name.trim() || "رابط خارجي",
      url: fullUrl,
      type,
    });
  };

  for (const item of raw) {
    if (!isLinkAttachment(item)) continue;
    pushUnique(item.name || "مستند / رابط خارجي", String(item.url || item.link || ""), item.type || "link");
  }

  for (const meta of parseEmbeddedMetadata(raw)) {
    if (typeof meta.linkUrl === "string" && meta.linkUrl.trim()) {
      pushUnique(typeof meta.linkName === "string" ? meta.linkName : "رابط خارجي توثيقي", meta.linkUrl);
    }
  }

  return links;
}

export function partitionDisbursementAttachments(attachmentsJson?: string | unknown[] | null): {
  metadataAttachments: { name: string; url: string; type?: string }[];
  links: DisbursementAttachmentLink[];
  hadExistingLinks: boolean;
} {
  const raw = parseRawAttachments(attachmentsJson);
  const metadataAttachments: { name: string; url: string; type?: string }[] = [];

  for (const item of raw) {
    if (!item || isLinkAttachment(item)) continue;
    metadataAttachments.push({
      name: String(item.name || ""),
      url: typeof item.url === "string" ? item.url : JSON.stringify(item.url ?? ""),
      ...(item.type ? { type: item.type } : {}),
    });
  }

  const extracted = extractDisbursementLinks(raw);
  const links = extracted.map((item) => ({
    id: generateLinkId(),
    name: item.name === "رابط خارجي" || item.name === "مستند / رابط خارجي" || item.name === "رابط خارجي توثيقي" ? "" : item.name,
    url: item.url,
  }));

  return {
    metadataAttachments,
    links,
    hadExistingLinks: extracted.length > 0,
  };
}

export function buildLinkAttachmentsPayload(
  enabled: boolean,
  links: DisbursementAttachmentLink[]
): { name: string; url: string; type: "link" }[] {
  if (!enabled) return [];
  return links
    .map((item) => ({
      name: item.name.trim() || "رابط خارجي",
      url: item.url.trim(),
      type: "link" as const,
    }))
    .filter((item) => item.url.length > 0);
}

interface DisbursementLinksFieldProps {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  links: DisbursementAttachmentLink[];
  onLinksChange: (links: DisbursementAttachmentLink[]) => void;
  checkboxId?: string;
  labelText?: string;
}

export function DisbursementLinksField({
  enabled,
  onEnabledChange,
  links,
  onLinksChange,
  checkboxId = "add-external-link",
  labelText = "إضافة رابط لطلب الصرف",
}: DisbursementLinksFieldProps) {
  const safeLinks = links.length > 0 ? links : [createEmptyDisbursementLink()];

  const handleToggle = (checked: boolean) => {
    onEnabledChange(checked);
    if (!checked) {
      onLinksChange([createEmptyDisbursementLink()]);
    } else if (links.length === 0) {
      onLinksChange([createEmptyDisbursementLink()]);
    }
  };

  const handleAddRow = () => {
    onLinksChange([...safeLinks, createEmptyDisbursementLink()]);
  };

  const handleRemoveRow = (id: string) => {
    const next = safeLinks.filter((item) => item.id !== id);
    onLinksChange(next.length > 0 ? next : [createEmptyDisbursementLink()]);
  };

  const handleUpdateRow = (id: string, field: "name" | "url", value: string) => {
    onLinksChange(safeLinks.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
  };

  return (
    <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-slate-100 dark:border-slate-800/40 mt-4 space-y-4 text-right">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 justify-start">
          <Checkbox
            id={checkboxId}
            checked={enabled}
            onCheckedChange={(checked) => handleToggle(!!checked)}
          />
          <Label
            htmlFor={checkboxId}
            className="text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
          >
            {labelText}
          </Label>
        </div>

        {enabled && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAddRow}
            className="h-8 gap-1.5 rounded-lg text-xs font-bold border-primary/30 text-primary hover:bg-primary/5 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة رابط</span>
          </Button>
        )}
      </div>

      {enabled && (
        <div className="space-y-3 pt-2 border-t border-slate-200/60 dark:border-slate-800/50">
          {safeLinks.map((link) => (
            <div
              key={link.id}
              className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end rounded-xl bg-white/70 dark:bg-slate-900/60 p-3 border border-slate-200/60 dark:border-slate-800/60"
            >
              <div className="space-y-2 text-right">
                <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                  اسم الرابط (اختياري)
                </Label>
                <Input
                  placeholder="مثال: عرض سعر شركة الأعمال"
                  value={link.name}
                  onChange={(e) => handleUpdateRow(link.id, "name", e.target.value)}
                  className="border-border rounded-xl h-11 text-right bg-background"
                />
              </div>

              <div className="space-y-2 text-right">
                <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                  الرابط (اختياري)
                </Label>
                <Input
                  placeholder="https://example.com/quotation"
                  value={link.url}
                  onChange={(e) => handleUpdateRow(link.id, "url", e.target.value)}
                  className="border-border rounded-xl h-11 text-left bg-background"
                  dir="ltr"
                />
              </div>

              {safeLinks.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => handleRemoveRow(link.id)}
                  aria-label="حذف الرابط"
                  title="حذف الرابط"
                  className="h-11 w-full md:w-11 rounded-xl text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface DisbursementAttachedLinksListProps {
  links: { name: string; url: string }[];
  className?: string;
}

export function DisbursementAttachedLinksList({ links, className }: DisbursementAttachedLinksListProps) {
  if (links.length === 0) return null;

  return (
    <div
      className={`bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-slate-200/70 dark:border-slate-800/60 space-y-3 text-right ${className ?? ""}`}
      dir="rtl"
    >
      <div className="flex items-center gap-2">
        <Link2 className="h-4 w-4 text-primary shrink-0" />
        <span className="text-xs text-slate-800 dark:text-slate-200 font-bold">
          الروابط المرفقة ({links.length})
        </span>
      </div>

      <div className="flex flex-col gap-2">
        {links.map((link, idx) => {
          const href = normalizeDisbursementUrl(link.url);
          return (
            <a
              key={`${href}-${idx}`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col gap-1 p-3 bg-blue-50/40 hover:bg-blue-50/80 border border-blue-100/60 dark:bg-blue-950/20 dark:hover:bg-blue-950/30 dark:border-blue-900/40 rounded-xl transition-all group"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-blue-700 dark:text-blue-300 truncate">
                  {link.name || `رابط خارجي #${idx + 1}`}
                </span>
                <ExternalLink className="h-4 w-4 text-blue-500 shrink-0 group-hover:text-blue-700 transition-colors" />
              </div>
              <span
                className="text-[11px] font-mono text-muted-foreground break-all text-left"
                dir="ltr"
              >
                {href}
              </span>
            </a>
          );
        })}
      </div>
    </div>
  );
}
