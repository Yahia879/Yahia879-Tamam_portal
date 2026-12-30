import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  data: {} as Record<string, any>,
}));

vi.mock("wouter", () => ({
  useParams: () => ({ id: "55" }),
  useLocation: () => ["/disbursements/requests/55/print", vi.fn()],
  Link: ({ children }: any) => children,
}));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, name: "أحمد", role: "super_admin", permissions: ["disbursements.view"] } }),
}));

vi.mock("@/hooks/usePermission", () => ({
  usePermission: () => true,
}));

vi.mock("@/contexts/DocumentTitleContext", () => ({
  useDocumentTitle: vi.fn(),
}));

vi.mock("@/lib/trpc", () => {
  function proxy(path: string[] = []): any {
    return new Proxy(() => undefined, {
      get: (_target, name: string) => {
        if (name === "useQuery") {
          return (_input: any, options: any = {}) => ({
            data: options.enabled === false ? undefined : state.data[path.join(".")],
            isLoading: false,
            refetch: vi.fn(),
          });
        }
        if (name === "useMutation") {
          return () => ({ mutate: vi.fn(), isPending: false });
        }
        if (name === "useContext" || name === "useUtils") {
          return () => proxy();
        }
        return proxy([...path, name]);
      },
    });
  }
  return { trpc: proxy() };
});

let DisbursementLinksField: typeof import("../client/src/components/DisbursementLinksField").DisbursementLinksField;
let DisbursementAttachedLinksList: typeof import("../client/src/components/DisbursementLinksField").DisbursementAttachedLinksList;
let buildLinkAttachmentsPayload: typeof import("../client/src/components/DisbursementLinksField").buildLinkAttachmentsPayload;
let extractDisbursementLinks: typeof import("../client/src/components/DisbursementLinksField").extractDisbursementLinks;
let partitionDisbursementAttachments: typeof import("../client/src/components/DisbursementLinksField").partitionDisbursementAttachments;
let DisbursementRequestPrint: typeof import("../client/src/pages/DisbursementRequestPrint").default;

beforeAll(async () => {
  vi.stubGlobal("React", React);
  const mod = await import("../client/src/components/DisbursementLinksField");
  DisbursementLinksField = mod.DisbursementLinksField;
  DisbursementAttachedLinksList = mod.DisbursementAttachedLinksList;
  buildLinkAttachmentsPayload = mod.buildLinkAttachmentsPayload;
  extractDisbursementLinks = mod.extractDisbursementLinks;
  partitionDisbursementAttachments = mod.partitionDisbursementAttachments;
  DisbursementRequestPrint = (await import("../client/src/pages/DisbursementRequestPrint")).default;
});

beforeEach(() => {
  vi.stubGlobal("React", React);
  state.data = {
    "organization.getSettings": { officialReportsName: "جمعية منارة" },
    "progressReports.list": [],
    "disbursements.getRequestById": {
      id: 55,
      requestNumber: "DR-2026-055",
      title: "طلب صرف متعدد الروابط",
      description: "توريد وتركيب",
      amount: "15000",
      status: "pending",
      requestedAt: "2026-12-01T10:00:00Z",
      requestedBy: 1,
      attachmentsJson: JSON.stringify([
        { name: "custom_supplier_info", url: JSON.stringify({ requestType: "supplier_one_time", name: "شركة الأعمال", bank: "الراجحي", iban: "SA000", requiredWorksDesc: "توريد" }), type: "metadata" },
        { name: "عرض سعر 1", url: "https://example.com/quote-1", type: "link" },
        { name: "عرض سعر 2", url: "example.com/quote-2", type: "link" },
      ]),
    },
  };
});

describe("Disbursement multiple links support", () => {
  it("renders add-link button, multiple link rows, and remove buttons when enabled", () => {
    const html = renderToStaticMarkup(
      <DisbursementLinksField
        enabled={true}
        onEnabledChange={vi.fn()}
        links={[
          { id: "1", name: "عرض سعر 1", url: "https://example.com/1" },
          { id: "2", name: "عرض سعر 2", url: "https://example.com/2" },
        ]}
        onLinksChange={vi.fn()}
      />
    );

    expect(html).toContain("إضافة رابط لطلب الصرف");
    expect(html).toContain("إضافة رابط");
    expect(html).toContain("اسم الرابط (اختياري)");
    expect(html).toContain("الرابط (اختياري)");
    expect(html).toContain("عرض سعر 1");
    expect(html).toContain("عرض سعر 2");
    expect(html).toContain('aria-label="حذف الرابط"');
  });

  it("hides remove button when only a single row exists and builds clean payload", () => {
    const html = renderToStaticMarkup(
      <DisbursementLinksField
        enabled={true}
        onEnabledChange={vi.fn()}
        links={[{ id: "1", name: "", url: "" }]}
        onLinksChange={vi.fn()}
      />
    );
    expect(html).not.toContain('aria-label="حذف الرابط"');

    expect(
      buildLinkAttachmentsPayload(true, [
        { id: "1", name: "عرض سعر 1", url: " https://example.com/1 " },
        { id: "2", name: "  ", url: "https://example.com/2" },
        { id: "3", name: "فارغ", url: "   " },
      ])
    ).toEqual([
      { name: "عرض سعر 1", url: "https://example.com/1", type: "link" },
      { name: "رابط خارجي", url: "https://example.com/2", type: "link" },
    ]);
    expect(buildLinkAttachmentsPayload(false, [{ id: "1", name: "a", url: "https://a.com" }])).toEqual([]);
  });

  it("preserves backward compatibility for single-link, legacy metadata, and multi-link records", () => {
    const legacy = JSON.stringify([
      {
        name: "custom_supplier_info",
        url: JSON.stringify({ name: "مورد", linkName: "ملف قديم", linkUrl: "https://legacy.example/file.pdf" }),
        type: "metadata",
      },
    ]);
    expect(extractDisbursementLinks(legacy)).toEqual([
      { name: "ملف قديم", url: "https://legacy.example/file.pdf", type: "link" },
    ]);

    const multi = JSON.stringify([
      { name: "linked_request_info", url: JSON.stringify({ reportId: 9 }), type: "metadata" },
      { name: "أول", url: "https://example.com/1", type: "link" },
      { name: "ثاني", url: "example.com/2", type: "link" },
    ]);
    const partitioned = partitionDisbursementAttachments(multi);
    expect(partitioned.hadExistingLinks).toBe(true);
    expect(partitioned.metadataAttachments).toHaveLength(1);
    expect(partitioned.links.map((l) => ({ name: l.name, url: l.url }))).toEqual([
      { name: "أول", url: "https://example.com/1" },
      { name: "ثاني", url: "https://example.com/2" },
    ]);
  });

  it("renders all attached links stacked vertically with clickable URLs in preview view", () => {
    const listHtml = renderToStaticMarkup(
      <DisbursementAttachedLinksList
        links={[
          { name: "عرض سعر 1", url: "https://example.com/1" },
          { name: "عرض سعر 2", url: "example.com/2" },
        ]}
      />
    );
    expect(listHtml).toContain("flex flex-col gap-2");
    expect(listHtml).toContain('href="https://example.com/1"');
    expect(listHtml).toContain('href="https://example.com/2"');

    const printHtml = renderToStaticMarkup(<DisbursementRequestPrint />);
    expect(printHtml).toContain("الروابط المرفقة (2)");
    expect(printHtml).toContain("عرض سعر 1");
    expect(printHtml).toContain("عرض سعر 2");
    expect(printHtml).toContain('href="https://example.com/quote-1"');
    expect(printHtml).toContain('href="https://example.com/quote-2"');
  });
});
