import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSeasonalSettings, MAWASIM_PERMISSIONS } from "../shared/mawasim";
import { sectionPermissionSelection } from "../shared/sectionPermissions";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  sessionPermissions: ["*", "mawasim.view", "mawasim.create", "mawasim.manage"] as string[],
  role: "super_admin",
  location: "/mawasim",
  search: "",
  params: { seasonId: "10", requestId: "12" },
  data: {} as Record<string, any>,
  loadingPaths: [] as string[],
  queries: [] as { path: string; enabled: boolean }[],
}));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, role: state.role, permissions: state.sessionPermissions } }),
}));
vi.mock("wouter", () => ({
  Link: ({ href, children }: any) => <a href={href}>{children}</a>,
  useLocation: () => [state.location, vi.fn()],
  useParams: () => state.params,
  useSearch: () => state.search,
}));
vi.mock("@/components/DashboardLayout", () => ({ default: ({ children }: any) => children }));
vi.mock("@/components/BeneficiaryLayout", () => ({ default: ({ children }: any) => children }));
vi.mock("@/components/EnhancedPagination", () => ({ default: () => null, usePersistedPage: () => [1, vi.fn(), vi.fn()] }));
vi.mock("@/components/FileUpload", () => ({ FileUpload: () => null }));
vi.mock("@/lib/trpc", () => {
  function proxy(path: string[] = []): any {
    return new Proxy(() => undefined, {
      get: (_target, name: string) => {
        if (name === "useQuery") {
          return (_input: any, options: any = {}) => {
            const key = path.join(".");
            const enabled = options.enabled !== false;
            state.queries.push({ path: key, enabled });
            const value = key === "permissions.getUserPermissions" ? state.permissions : state.data[key];
            const isLoading = enabled && state.loadingPaths.includes(key);
            return { data: enabled && !isLoading ? value : undefined, isLoading, isSuccess: enabled && !isLoading && value !== undefined, error: null, refetch: vi.fn() };
          };
        }
        if (name === "useMutation") return () => ({ mutate: vi.fn(), isPending: false });
        if (name === "useUtils") return () => proxy();
        return proxy([...path, name]);
      },
    });
  }
  return { trpc: proxy() };
});

let MawasimStaff: React.ComponentType;
let MawasimRequestDetailsPage: React.ComponentType;
let MawasimSettingsPage: React.ComponentType;
let RequestDetails: React.ComponentType<any>;
let SeasonEditor: React.ComponentType<any>;
let MawasimScheduleReportDocument: React.ComponentType<any>;
let MawasimWorkOrderPrint: React.ComponentType;
let MawasimWorkOrderBatch: React.ComponentType;
let NewDirectDisbursementOrder: React.ComponentType;
let PermissionRouteGuard: React.ComponentType<{ children: React.ReactNode }>;
let MawasimRequestForm: React.ComponentType<any>;
let filterAndSortSeasonRequests: any;
let buildSeasonalExcelPayload: any;
let Requests: React.ComponentType;
let SeasonalRequestCreate: React.ComponentType;

beforeAll(async () => {
  vi.stubGlobal("React", React);
  const staffMod = await import("../client/src/pages/MawasimStaff");
  MawasimStaff = staffMod.default;
  MawasimRequestDetailsPage = staffMod.MawasimRequestDetailsPage;
  MawasimSettingsPage = staffMod.MawasimSettingsPage;
  RequestDetails = staffMod.RequestDetails;
  SeasonEditor = staffMod.SeasonEditor;
  MawasimScheduleReportDocument = (await import("../client/src/components/MawasimScheduleReport")).MawasimScheduleReportDocument;
  MawasimWorkOrderPrint = (await import("../client/src/pages/MawasimWorkOrderPrint")).default;
  MawasimWorkOrderBatch = (await import("../client/src/pages/MawasimWorkOrderBatch")).default;
  NewDirectDisbursementOrder = (await import("../client/src/pages/NewDirectDisbursementOrder")).default;
  PermissionRouteGuard = (await import("../client/src/components/PermissionRouteGuard")).default;
  MawasimRequestForm = (await import("../client/src/components/MawasimRequestForm")).default;
  filterAndSortSeasonRequests = staffMod.filterAndSortSeasonRequests;
  buildSeasonalExcelPayload = staffMod.buildSeasonalExcelPayload;
  Requests = (await import("../client/src/pages/Requests")).default;
  SeasonalRequestCreate = (await import("../client/src/pages/SeasonalRequestCreate")).default;
});

function sampleStaffData(withSeason = true) {
  const settings = defaultSeasonalSettings();
  const season = withSeason
    ? { id: 10, hijriYear: 1448, title: "موسم رمضان 1448", managerId: 5, managerName: "خالد العمري", isOpen: true, settings }
    : null;
  return {
    season,
    seasons: season ? [season] : [],
    employees: [
      { id: 5, name: "خالد العمري", email: "khaled@example.com", role: "project_manager", roleNameAr: "مدير المشروع", position: "مدير برامج", department: "المشاريع" },
      { id: 8, name: "فاطمة السالم", email: "fatima@example.com", role: "projects_office", roleNameAr: "مكتب المشاريع", position: null, department: null },
    ],
    capacity: [],
    requests: [],
  };
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("localStorage", { getItem: () => null });
  state.role = "super_admin";
  state.location = "/mawasim";
  state.search = "";
  state.params = { seasonId: "10", requestId: "12" };
  state.permissions = ["mawasim.view"];
  state.sessionPermissions = ["*", "mawasim.view", "mawasim.create", "mawasim.manage"];
  state.queries = [];
  state.loadingPaths = [];
  state.data = {
    "mawasim.staff": sampleStaffData(true),
    "mawasim.searchMosques": [],
    "requests.search": { requests: [], total: 0 },
  };
});

it("authorizes the Mawasim direct form with the season and Mawasim disbursement permissions", () => {
  state.location = "/disbursement-orders/new-direct";
  state.search = "source=mawasim-settlement&seasonId=10";
  const renderRoute = () => renderToStaticMarkup(<PermissionRouteGuard><span>نموذج صرف مواسم</span></PermissionRouteGuard>);
  state.permissions = ["mawasim.view", "disbursement_orders.view", "disbursement_orders.create_direct"];
  expect(renderRoute()).not.toContain("نموذج صرف مواسم");
  state.permissions = ["mawasim.create_disbursements"];
  expect(renderRoute()).not.toContain("نموذج صرف مواسم");
  state.permissions = ["mawasim.view_assigned", "mawasim.create_disbursements"];
  expect(renderRoute()).toContain("نموذج صرف مواسم");
});

it("allows Mawasim-only payment creators into the chooser and the closure step", () => {
  state.location = "/disbursement-orders/new-direct";
  state.permissions = ["mawasim.view_assigned", "mawasim.create_direct_disbursements"];
  state.sessionPermissions = state.permissions;
  const renderRoute = () => renderToStaticMarkup(<PermissionRouteGuard><span>صفحة أمر الصرف</span></PermissionRouteGuard>);

  expect(renderRoute()).toContain("صفحة أمر الصرف");
  state.search = "source=mawasim-selection";
  expect(renderRoute()).toContain("صفحة أمر الصرف");
  state.search = "source=mawasim-settlement&seasonId=10&from=direct";
  expect(renderRoute()).toContain("صفحة أمر الصرف");
  state.search = "source=mawasim-settlement&seasonId=10";
  expect(renderRoute()).not.toContain("صفحة أمر الصرف");
  state.search = "source=custom";
  expect(renderRoute()).not.toContain("صفحة أمر الصرف");
  state.permissions = ["mawasim.view_assigned", "mawasim.create_disbursements"];
  state.search = "source=mawasim-selection";
  expect(renderRoute()).not.toContain("صفحة أمر الصرف");
});

it("warns managers about missing prices and shows price inputs for disabled services", () => {
  const base = sampleStaffData(true);
  expect(renderToStaticMarkup(<MawasimStaff />)).not.toContain("أسعار وحدات الخدمات غير مكتملة");
  state.permissions = ["mawasim.view", "mawasim.manage"];
  const dashboard = renderToStaticMarkup(<MawasimStaff />);
  expect(dashboard).toContain("أسعار وحدات الخدمات غير مكتملة");
  expect(dashboard).toContain("استكمال أسعار الوحدات");

  const settings = renderToStaticMarkup(<SeasonEditor season={base.season} employees={[]} onCancel={vi.fn()} onSave={vi.fn()} />);
  expect(settings).toContain('aria-label="سعر وحدة ضبط الصوتيات (ريال)"');
  expect(settings).toContain("أكمل أسعار الوحدات لحفظ الموسم.");
});

it("shows both direct-order types and opens the existing Mawasim closure picker", () => {
  state.location = "/disbursement-orders/new-direct";
  state.permissions = ["disbursement_orders.create_direct", "mawasim.view"];
  expect(renderToStaticMarkup(<NewDirectDisbursementOrder />)).not.toContain("إنشاء أمر صرف لبرنامج مواسم");
  state.permissions = ["disbursement_orders.create_direct", "mawasim.view", "mawasim.create_direct_disbursements"];
  const chooser = renderToStaticMarkup(<NewDirectDisbursementOrder />);
  expect(chooser).toContain("إنشاء أمر صرف مخصص");
  expect(chooser).toContain("إنشاء أمر صرف لبرنامج مواسم");
  expect(state.queries).not.toContainEqual({ path: "mawasim.settlementCandidates", enabled: true });

  state.search = "source=mawasim-selection&seasonId=10";
  state.data["mawasim.settlementSeasons"] = [{ id: 10, title: "رمضان", hijriYear: 1448 }];
  state.data["mawasim.settlementCandidates"] = [{
    requestId: 12, workOrderId: "wo_12_01", orderNumber: "WO-12-01", mosqueName: "جامع الفاروق",
    closedAt: "2026-04-15", amountHalalas: 50000, selectable: true, quantities: { carpet: 10000 }, linkedPayments: [],
  }];
  const picker = renderToStaticMarkup(<NewDirectDisbursementOrder />);
  expect(picker).toContain("تحديد أمر الإغلاق WO-12-01");
  expect(picker).toContain("العودة إلى نوع أمر الصرف");
  expect(picker).toContain("الموسم وأوامر الإغلاق");
  expect(picker).toContain("تعبئة البيانات");
  expect(picker).toContain("المراجعة");
  expect(picker).toMatch(/start="2"[\s\S]*?aria-current="step"[\s\S]*?>٢<\/span>[\s\S]*?الموسم وأوامر الإغلاق[\s\S]*?>٣<\/span>[\s\S]*?تعبئة البيانات[\s\S]*?>٤<\/span>[\s\S]*?المراجعة/);
  expect(state.queries).toContainEqual({ path: "mawasim.settlementSeasons", enabled: true });
  expect(state.queries).toContainEqual({ path: "mawasim.settlementCandidates", enabled: true });
});

it("labels and routes Mawasim notifications by their relation even if the mosque name mentions Sedana", async () => {
  const { default: Notifications } = await import("../client/src/pages/Notifications");
  const mawasim = {
    id: 1,
    title: "تم استلام طلب برنامج مواسم",
    message: "تم استلام طلب مواسم لمسجد تجربة سدانة.",
    relatedType: "mawasim_request",
    relatedId: 145,
    mawasimSeasonId: 2,
  };
  state.data["notifications.getMyNotifications"] = { notifications: [mawasim], totalPages: 1 };

  const staffHtml = renderToStaticMarkup(<Notifications />);
  expect(staffHtml).toContain(">برنامج مواسم</span>");
  expect(staffHtml).toContain('href="/mawasim/requests/2/145"');
  expect(staffHtml).not.toContain(">برنامج سدانة</span>");
  expect(staffHtml).not.toContain("/sedana/execution");

  state.data["notifications.getMyNotifications"].notifications.push({
    id: 3,
    title: "تكليف مجمّع بأوامر عمل مواسم",
    message: "أُسندت إليك أوامر عمل من طلبات مختلفة.",
    relatedType: "mawasim_work_assignment",
  });
  expect(renderToStaticMarkup(<Notifications />)).toContain('href="/mawasim/assignments"');
  state.data["notifications.getMyNotifications"].notifications.pop();

  state.role = "service_requester";
  const beneficiaryHtml = renderToStaticMarkup(<Notifications />);
  expect(beneficiaryHtml).toContain('href="/my-requests?seasonal=mawasim"');
  expect(beneficiaryHtml).not.toContain("تأكيد الاستلام");

  state.data["notifications.getMyNotifications"].notifications.push({
    id: 2,
    title: "شحنة مستلزمات",
    message: "تم تجهيز الشحنة.",
    relatedType: "sedana_execution",
    relatedId: 301,
  });
  const mixedHtml = renderToStaticMarkup(<Notifications />);
  expect(mixedHtml).toContain(">برنامج سدانة</span>");
  expect(mixedHtml).toContain('href="/requests/301"');
  expect(mixedHtml).toContain("تأكيد الاستلام");
});

it.each([
  { seasonId: 10, requestId: 12, orderId: "wo_12_01", orderNumber: "WO-12-01" },
  { seasonId: 2, requestId: 137, orderId: "wo_137_1", orderNumber: "WO-137-01" },
  { seasonId: 2, requestId: 136, orderId: "wo_136_2", orderNumber: "WO-136-02" },
  { seasonId: 2, requestId: 137, orderId: "wo_137_2", orderNumber: "WO-137-02" },
])("keeps the requested fields and the classic layout in both print views for $orderNumber", ({ seasonId, requestId, orderId, orderNumber }) => {
  state.permissions = ["mawasim.view_requests"];
  state.params = { seasonId: String(seasonId), requestId: String(requestId) };
  const workOrder = {
    id: orderId, orderNumber, services: ["water"], status: "completed",
    scheduledFor: "2026-04-15", assigneeName: "المسؤول التجريبي",
    closure: {
      closedAt: "2026-04-16", totalAmountSar: 126, notes: "تم التنفيذ", disbursementOrderNumber: "DO-12-01",
      items: [{ id: "water", service: "water", label: "سقيا الماء", approvedQuantity: 20, actualQuantity: 21, unit: "كرتون", unitPriceSar: 6, actualAmountSar: 126, delivered: true }],
    },
  };
  const request = {
    id: requestId, mosqueName: "جامع الفاروق", requested: { water: 20 }, scheduledFor: workOrder.scheduledFor,
    snapshot: { city: "أبها", district: "المنسك", address: "الشارع العام", worshippers: 50 },
    imamName: "اسم الإمام للاختبار", imamPhone: "0500000001",
    specialRequest: "طلب تجريبي خاص", createdAt: "2026-04-13", workOrders: [workOrder],
  };
  state.data["mawasim.workOrder"] = { request, season: sampleStaffData().season, selectedWorkOrder: workOrder };
  state.data["organization.getSettings"] = { officialReportsName: "اسم الجمعية في التقارير", logoUrl: "/report-logo.png" };
  for (const mode of ["work_order", "closure"]) {
    state.search = `workOrderId=${workOrder.id}&mode=${mode}`;
    const html = renderToStaticMarkup(<MawasimWorkOrderPrint />);
    expect(html).toContain("طباعة / حفظ PDF");
    expect(html).toContain(orderNumber);
    expect(html).toContain('class="mawasim-classic-paper"');
    expect(html).toContain('class="mawasim-classic-rule"');
    expect(html).toContain("<table");
    expect(html).toContain("معلومات المسجد");
    expect(html).toContain("اسم الجمعية في التقارير");
    expect(html).toContain("/report-logo.png");
    expect(html).toContain("جامع الفاروق");
    expect(html).toContain("الشارع العام");
    expect(html).toContain("اسم الإمام للاختبار");
    expect(html).toContain("0500000001");
    for (const removed of ["الطلب الكامل", "عرض أمر العمل", "موعد التنفيذ", "الفترة الزمنية", "المسؤول المكلّف", "المقاول / المنفّذ", "تأكيد إمام المسجد بالاستلام", request.specialRequest]) {
      expect(html).not.toContain(removed);
    }
    if (mode === "closure") {
      expect(html).toContain("تقرير الإغلاق الفعلي");
      expect(html).toContain('dateTime="2026-04-16"');
      expect(html).not.toContain('dateTime="2026-04-15"');
      expect(html).toContain("الكمية المنفّذة");
      expect(html).toContain("٢٠ كرتون");
      expect(html).toContain("٢١ كرتون");
      expect(html).toContain("٦ ريال");
      expect(html).toContain("١٢٦ ريال");
      expect(html).toContain("DO-12-01");
      expect(html).not.toContain("ملاحظات");
    } else {
      expect(html).toContain("أمر عمل سقيا الماء");
      expect(html).toContain("٢٠ كرتون");
      expect(html).toContain("تاريخ التنفيذ");
      expect(html).toContain('dateTime="2026-04-15"');
      expect(html).not.toContain("رقم الهوية");
    }
  }
});

it("shows a simplified Mawasim order form with prefilled details and empty beneficiary fields", () => {
  state.permissions = ["mawasim.view", "disbursement_orders.view", "disbursement_orders.create_direct"];
  state.search = "seasonId=10&tab=disbursements";
  expect(renderToStaticMarkup(<MawasimStaff />)).not.toContain("إنشاء أمر صرف");
  expect(state.queries).not.toContainEqual({ path: "mawasim.settlementCandidates", enabled: true });
  state.permissions = ["mawasim.view", "mawasim.create_disbursements"];
  const report = { requestId: 12, workOrderId: "wo_12_01", orderNumber: "WO-12-01", mosqueName: "جامع الفاروق", closedAt: "2026-04-15" };
  state.data["mawasim.settlementCandidates"] = [
    { ...report, quantities: { carpet: 10000 }, amountHalalas: 50000, paymentPreview: false, pending: true, selectable: false,
      linkedPayments: [{ id: 345, orderNumber: "DO-2026-0333", status: "pending" }] },
    { ...report, requestId: 13, workOrderId: "wo_demo_13_01", orderNumber: "WO-DEMO-13-01", quantities: { carpet: 14725 }, amountHalalas: 73625,
      paymentPreview: true, pending: false, selectable: true, linkedPayments: [] },
  ];
  const list = renderToStaticMarkup(<MawasimStaff />);
  expect(list).toContain("أوامر الصرف");
  expect(list).toContain("أوامر الإغلاق");
  expect(list).toContain("WO-12-01");
  expect(list).toContain("WO-DEMO-13-01");
  expect(list).toContain("إنشاء أمر صرف");
  expect(list).toContain("bg-muted text-muted-foreground cursor-not-allowed");
  expect(list).toContain("DO-2026-0333");
  expect(list).toMatch(/<button(?=[^>]*aria-label="تحديد أمر الإغلاق WO-12-01")(?=[^>]*\sdisabled)[^>]*>/);
  expect(list).toContain("١٤٧٫٢٥ م²");
  expect(list).not.toContain("غسيل الفرش ·");
  expect(list).not.toContain("للمعاينة");
  expect(list).not.toContain("جهة غير مسندة");
  expect(list).not.toContain("رصيد السقيا المسبق");
  expect(list).not.toContain("عرض التقارير التجريبية");
  expect(list).not.toContain("اختر من سجل الموردين");
  expect(list).not.toContain("إصدار أمر الصرف للاعتماد");

  state.search = "source=mawasim-settlement&seasonId=10";
  state.data["mawasim.settlementDraft"] = { title: "دفعة مواسم مجمّعة", description: "غسيل الفرش 100 م²", mainProjectName: "برنامج مواسم",
    customProjectName: "موسم رمضان", amount: 500, totalHalalas: 50000, quantities: { carpet: 10000 }, reports: [report],
    items: [{ id: "carpet-1", itemName: "غسيل الفرش", unit: "م²", quantity: 100, unitPrice: 5, totalPrice: 500 }], paymentPreview: true };
  const previousWindow = globalThis.window;
  vi.stubGlobal("window", { sessionStorage: { getItem: () => JSON.stringify({ seasonId: 10, services: ["carpet"], entries: [report] }) } });
  try {
    const form = renderToStaticMarkup(<NewDirectDisbursementOrder />);
    expect(form).toContain("إضافة أمر صرف مباشر");
    expect(form).toContain('value="دفعة مواسم مجمّعة"');
    expect(form).toContain('value="موسم رمضان"');
    expect(form).toContain('value="500"');
    expect(form).not.toContain("بنود أوامر الإغلاق");
    expect(form).not.toContain("تقارير تجريبية لمعاينة النموذج فقط");
    expect(form).toMatch(/<input[^>]*placeholder="الاسم الثلاثي أو اسم الشركة"[^>]*value=""/);
    expect(form).toMatch(/<input[^>]*placeholder="SA\.\.\."[^>]*value=""/);
    expect(form).not.toContain("اختر المورد أو المقاول");
    expect(state.queries).not.toContainEqual({ path: "mawasim.paymentSuppliers", enabled: true });
    expect(state.queries).toContainEqual({ path: "mawasim.settlementDraft", enabled: true });
  } finally {
    vi.stubGlobal("window", previousWindow);
  }
});

it("links the request list and settings to their separate pages, including a closed season", () => {
  const base = sampleStaffData();
  const season = { ...base.season!, isOpen: false };
  const request = {
    id: 12, seasonId: 10, status: "approved", mosqueName: "جامع الفاروق", approved: { water: 10 }, requested: { water: 10 },
    scheduledFor: "2026-04-15",
    contact: { name: "إمام تجريبي", phone: "0500000000" },
    imamName: "إمام المسجد المكلّف", imamPhone: "0500000002",
    snapshot: { city: "أبها", district: "المنسك", address: "الشارع العام", worshippers: 50 },
    workOrders: [
      { id: "wo_12_01", orderNumber: "WO-12-01", status: "scheduled", services: ["water"], scheduledFor: "2026-04-15", timeSlot: "morning_early" },
      { id: "wo_12_02", orderNumber: "WO-12-02", status: "cancelled", services: ["water"], scheduledFor: "2026-04-16", timeSlot: "morning_early" },
      { id: "wo_12_03", orderNumber: "WO-12-03", status: "scheduled", services: ["audio"], scheduledFor: "2026-04-16", timeSlot: "morning_early" },
    ],
  };
  state.role = "projects_office";
  state.permissions = ["mawasim.view", "mawasim.view_requests", "mawasim.manage", "mawasim.approve_requests"];
  state.data["mawasim.staff"] = { ...base, season, requests: [request] };
  state.data["mawasim.workOrder"] = { season, request, employees: [] };
  const list = renderToStaticMarkup(<MawasimStaff />);
  expect(list).toContain('href="/mawasim/requests/10/12"');
  expect(list).toContain("عرض التفاصيل");
  expect(list).not.toContain('href="/mawasim/requests/10/12/print');
  expect(list).toContain('href="/mawasim/settings/10"');
  expect(list).not.toContain("تجميع أوامر العمل");
  expect(list).not.toContain("حفظ الكميات المحددة");
  expect(list).not.toContain("حفظ الموسم");
  const details = renderToStaticMarkup(<MawasimRequestDetailsPage />);
  expect(details).toContain("تعديل الكميات المعتمدة");
  expect(details).not.toContain("حفظ الكميات المحددة");
  expect(details).toContain("رجوع إلى طلبات الموسم");
  expect(details).toContain('href="/mawasim/requests/10/12/orders"');
  state.search = "tab=services";
  const selectedServicesTab = /id="mawasim-tab-services" aria-selected="true"/;
  expect(renderToStaticMarkup(<MawasimRequestDetailsPage />)).toMatch(selectedServicesTab);
  state.data["mawasim.workOrder"] = {
    season,
    employees: [],
    request: {
      ...request,
      extraServices: [{ id: "extra-fragrance", category: "fragrance", title: "تعطير المسجد", quantity: 7.25, unit: "مسجد", costHalalas: 0 }],
    },
  };
  const updatedDetails = renderToStaticMarkup(<MawasimRequestDetailsPage />);
  expect(updatedDetails).toMatch(selectedServicesTab);
  expect(updatedDetails).toContain("7.25 مسجد");
  const summary = updatedDetails.slice(updatedDetails.indexOf("ملخص الخدمات والكميات"), updatedDetails.indexOf('id="mawasim-panel-execution"'));
  expect(summary).toContain("تعطير المسجد");
  state.search = "";
  const batch = renderToStaticMarkup(<MawasimWorkOrderBatch />);
  expect(batch).toContain('href="/mawasim/requests/10/12"');
  expect(batch).toContain("WO-12-01");
  expect(batch).toContain("معاينة أمر العمل المدمج");
  expect(batch).toContain("معاينة أمر العمل");
  expect(batch).not.toContain("WO-12-02");
  expect(batch).not.toContain('type="date"');
  state.search = "mode=merged&orderId=wo_12_01&orderId=wo_12_03";
  const merged = renderToStaticMarkup(<MawasimWorkOrderPrint />);
  expect(merged).toContain('class="mawasim-classic-paper"');
  expect(merged).toContain('class="mawasim-classic-rule"');
  expect(merged).toContain("data-mawasim-pdf-style");
  expect(merged).toContain("تاريخ الدمج");
  expect(merged).toContain("معلومات المسجد");
  expect(merged).toContain("جامع الفاروق");
  expect(merged).toContain("أبها، المنسك، الشارع العام");
  expect(merged).toContain("إمام المسجد المكلّف");
  expect(merged).toContain("0500000002");
  expect(merged).toContain("WO-12-01");
  expect(merged).toContain("WO-12-03");
  expect(merged).toContain("١٠ كرتون");
  expect(merged).not.toContain("WO-12-02");
  expect(merged.match(/<article\b/g)).toHaveLength(1);
  state.search = "mode=merged&orderId=wo_12_02";
  expect(renderToStaticMarkup(<MawasimWorkOrderPrint />)).toContain("تعذّر العثور على أوامر العمل المختارة.");
  expect(renderToStaticMarkup(<MawasimSettingsPage />)).toContain("حفظ الموسم");
});

it("renders the direct disbursement form with fields from the Mawasim closure", () => {
  state.search = "source=mawasim&seasonId=10&requestId=12&workOrderId=wo_12_01";
  state.data["mawasim.disbursementDraft"] = {
    mainProjectName: "برنامج مواسم", customProjectName: "رمضان - جامع الفاروق",
    title: "أمر صرف مواسم WO-12-01", description: "وصف أعمال جامع الفاروق", amount: 1575,
    beneficiaryName: "مورد تجريبي", beneficiaryBank: "مصرف تجريبي", beneficiaryIban: "SA123", bankAccountName: "حساب المورد",
  };
  const html = renderToStaticMarkup(<NewDirectDisbursementOrder />);
  expect(html).toContain('value="أمر صرف مواسم WO-12-01"');
  expect(html).toContain('value="رمضان - جامع الفاروق"');
  expect(html).toContain("وصف أعمال جامع الفاروق");
  expect(html).toContain('value="1575"');
  expect(html).toContain('value="مورد تجريبي"');
  expect(html).toContain('value="مصرف تجريبي"');
  expect(html).toContain('value="SA123"');
  expect(html).toContain('value="حساب المورد"');
});

it("shows both merge types in the registry and expandable cards in the assignment page", async () => {
  const { MawasimWorkOrderGroupsPage, MawasimWorkOrderGroupsPanel } = await import("../client/src/features/mawasim/components/MawasimWorkOrderGroupsPage");
  state.permissions = ["mawasim.view", "mawasim.view_requests"];
  const first = { requestId: 20, mosqueId: 10, mosqueName: "جامع النور", orderNumber: "WO-20", workOrderId: "wo20", labels: ["غسيل الفرش"] };
  const second = { requestId: 21, mosqueId: 11, mosqueName: "جامع الهلال", orderNumber: "WO-21", workOrderId: "wo21", labels: ["تعطير المسجد"] };
  const createdAt = "2026-12-23T10:00:00.000Z";
  state.data["mawasim.workOrderGroups"] = { page: 1, totalPages: 1, groups: [
    { id: "assignment", kind: "assignment", createdAt, assigneeName: "موظف تجريبي", orders: [first, second] },
    { id: "internal", kind: "request", createdAt, assigneeName: null, orders: [first, { ...first, workOrderId: "wo22", orderNumber: "WO-22", labels: ["سقيا الماء"] }] },
  ] };
  const html = renderToStaticMarkup(<MawasimWorkOrderGroupsPage />);
  expect(html).toContain("تكليف مجمّع");
  expect(html).toContain("دمج داخل الطلب");
  expect(html).toMatch(/جامع النور<\/h4>[\s\S]*?غسيل الفرش[\s\S]*?جامع الهلال<\/h4>[\s\S]*?تعطير المسجد/);
  expect(html).toContain("سقيا الماء");
  const cards = renderToStaticMarkup(<MawasimWorkOrderGroupsPanel collapsible />);
  expect(cards.match(/<details\b/g)).toHaveLength(2);
  expect(cards).not.toMatch(/<details\b[^>]*\sopen(?:=""|(?=[\s>]))/);
  expect(cards).toMatch(/<summary\b[^>]*>[\s\S]*?تكليف مجمّع[\s\S]*?<\/summary>[\s\S]*?WO-20[\s\S]*?WO-21/);
});

it("opens grouped assignment on its own season page and lists selectable work orders inside each request", async () => {
  const { MawasimAssignOrdersPage } = await import("../client/src/features/mawasim/components/MawasimAssignOrdersPage");
  state.permissions = ["mawasim.view", "mawasim.schedule_execution"];
  expect(renderToStaticMarkup(<MawasimStaff />)).toContain('href="/mawasim/assign-work-orders/10"');
  state.location = "/mawasim/assign-work-orders/10";
  const first = {
    requestId: 20, mosqueId: 10, mosqueName: "جامع النور", orderNumber: "WO-20", workOrderId: "wo20",
    labels: ["غسيل الفرش"], status: "scheduled", scheduledFor: "2026-12-28", selectable: true, closed: false, grouped: false,
  };
  const closed = { ...first, orderNumber: "WO-21", workOrderId: "wo21", labels: ["سقيا الماء"], selectable: false, closed: true };
  state.data["mawasim.assignmentOptions"] = {
    seasonTitle: "موسم رمضان 1448", page: 1, totalPages: 1, totalRequests: 1, employees: [],
    requests: [{ requestId: 20, mosqueName: first.mosqueName, orders: [first, closed] }],
  };
  const html = renderToStaticMarkup(<PermissionRouteGuard><MawasimAssignOrdersPage /></PermissionRouteGuard>);
  expect(html).toContain("تكليف مجمّع بأوامر عمل");
  expect(html).toContain("أوامر العمل المجمّعة");
  expect(html).toMatch(/<details\b[^>]*><summary\b[^>]*>[\s\S]*?جامع النور[\s\S]*?<\/summary>[\s\S]*?غسيل الفرش[\s\S]*?سقيا الماء[\s\S]*?<\/details>/);
  const checkboxes = html.match(/<button\b[^>]*role="checkbox"[^>]*>/g) ?? [];
  expect(checkboxes).toHaveLength(2);
  expect(checkboxes[0]).not.toMatch(/\sdisabled(?:=""|(?=\s|>))/);
  expect(checkboxes[1]).toMatch(/\sdisabled(?:=""|(?=\s|>))/);
  expect(html).toContain("صدر أمر إغلاق");
  expect(html).toContain("مراجعة التقرير");
  expect(html).not.toContain("إرسال التكليف");
  expect(html).not.toContain("mawasim-classic-paper");
  state.permissions = ["mawasim.view"];
  expect(renderToStaticMarkup(<PermissionRouteGuard><MawasimAssignOrdersPage /></PermissionRouteGuard>)).not.toContain("مراجعة التقرير");
});

it("shows the classic report and a print action in review without assignment controls", async () => {
  const { MawasimAssignmentReview } = await import("../client/src/features/mawasim/components/MawasimAssignmentReview");
  const orders = [20, 21].map(requestId => ({ seasonId: 10, requestId, workOrderId: `wo${requestId}` }));
  state.data["organization.getSettings"] = { officialReportsName: "جمعية عمارة المساجد", logoUrl: "/logo.png" };
  state.data["mawasim.savedAssignmentReport"] = { mergedAt: "2026-12-24T12:00:00.000Z", requests: orders.map(({ requestId, workOrderId }, index) => ({
    request: { id: requestId, mosqueName: index ? "جامع الهلال" : "جامع النور", snapshot: { city: "أبها", district: "المنسك", address: "الشارع العام" },
      contact: { name: "إمام المسجد", phone: "0500000000" }, approved: { water: index ? 30 : 40 }, requested: { water: 99 }, extraServices: [] },
    orders: [{ id: workOrderId, orderNumber: `WO-${requestId}`, services: ["water"], status: "scheduled", scheduledFor: "2026-12-28" }],
  })) };
  const html = renderToStaticMarkup(<MawasimAssignmentReview seasonId={10} reportId="f5404bde-d9d4-4a3b-a578-8a01f24984a9" onBack={vi.fn()} />);
  expect(html.match(/<article\b/g)).toHaveLength(1);
  expect(html).toContain("تقرير أوامر العمل المدمج");
  expect(html).toContain('src="/logo.png"');
  expect(html).toMatch(/جامع النور[\s\S]*?WO-20[\s\S]*?٤٠ كرتون[\s\S]*?جامع الهلال[\s\S]*?WO-21[\s\S]*?٣٠ كرتون/);
  expect(html).toContain("طباعة التقرير");
  expect(html).toMatch(/<div data-mawasim-assignment-print[^>]*>/);
  expect(html).not.toContain("الموظف المكلّف");
  expect(html).not.toContain("إرسال التكليف");
  expect(html).not.toContain('role="checkbox"');
});

it("offers approval revocation, scheduling, and closing independently based on dedicated permissions", () => {
  const request = {
    id: 12, seasonId: 10, status: "approved", mosqueName: "جامع الفاروق",
    requested: { water: 20 }, approved: { water: 15 },
    contact: { name: "إمام تجريبي", phone: "0500000000" },
    snapshot: { city: "أبها", district: "المنسك", address: "الشارع العام", worshippers: 50, men: null, women: null },
  };
  const props = { season: sampleStaffData().season, refresh: vi.fn() };
  const reviewerOnly = renderToStaticMarkup(<RequestDetails {...props} request={request} canApprove canAdjustQuantities />);
  expect(reviewerOnly).toContain("تعديل الكميات المعتمدة");
  expect(reviewerOnly).not.toContain("حفظ الكميات المحددة");
  expect(reviewerOnly).not.toContain("إلغاء الاعتماد");
  expect(reviewerOnly).not.toContain("جدولة وتكليف / إصدار أمر عمل");
  expect(reviewerOnly).not.toContain("رفع تقرير إغلاق مباشر");

  const revoker = renderToStaticMarkup(
    <RequestDetails {...props} request={{ ...request, approved: { water: 20 } }} canApprove={false} canRevokeApproval />,
  );
  expect(revoker).toContain("إلغاء الاعتماد");
  expect(revoker).not.toContain("جدولة وتكليف / إصدار أمر عمل");
  expect(revoker).not.toContain("رفع تقرير إغلاق مباشر");

  const scheduler = renderToStaticMarkup(
    <RequestDetails {...props} request={request} canApprove={false} canScheduleExecution />,
  );
  expect(scheduler).toContain("جدولة وتكليف / إصدار أمر عمل");
  expect(scheduler).not.toContain("إلغاء الاعتماد");
  expect(scheduler).not.toContain("رفع تقرير إغلاق مباشر");

  const closer = renderToStaticMarkup(
    <RequestDetails {...props} request={request} canApprove={false} canIssueClosingOrder />,
  );
  expect(closer).not.toContain("رفع تقرير إغلاق");
  expect(closer).not.toContain("إلغاء الاعتماد");
  expect(closer).not.toContain("جدولة وتكليف / إصدار أمر عمل");

  expect(renderToStaticMarkup(<RequestDetails {...props} request={request} canManage canApprove={false} />))
    .not.toContain("إلغاء الاعتماد");
  const order = { id: "wo_12_01", orderNumber: "WO-12-01", services: ["water"], scheduledFor: "2026-04-20", timeSlot: "morning_early" };
  for (const status of ["scheduled", "cancelled"]) {
    const withOrder = { ...request, workOrders: [{ ...order, status }] };
    const html = renderToStaticMarkup(
      <RequestDetails {...props} request={withOrder} canApprove canRevokeApproval canScheduleExecution canIssueClosingOrder />,
    );
    expect(html).not.toContain("إلغاء الاعتماد");
    expect(html.includes("تعديل موعد التنفيذ")).toBe(status === "scheduled");
    expect(html.includes("رفع تقرير الإغلاق")).toBe(status === "scheduled");
    expect(renderToStaticMarkup(<RequestDetails {...props} request={withOrder} canApprove canScheduleExecution={false} />))
      .not.toContain("تعديل موعد التنفيذ");
    expect(renderToStaticMarkup(<RequestDetails {...props} request={withOrder} canApprove canIssueClosingOrder={false} />))
      .not.toContain("رفع تقرير الإغلاق");
  }
  const completedOrder = { ...order, status: "completed", closure: { closedAt: "2026-04-20", totalAmountSar: 0, items: [] } };
  const closedHtml = renderToStaticMarkup(
    <RequestDetails {...props} request={{ ...request, workOrders: [completedOrder] }} canApprove={false} canIssueClosingOrder />,
  );
  expect(closedHtml).toContain("طباعة تقرير الإغلاق");
  expect(closedHtml).not.toContain("تعديل الإغلاق");
  expect(closedHtml).not.toContain("رفع تقرير الإغلاق");
  expect(renderToStaticMarkup(<RequestDetails {...props} request={{ ...request, execution: { performed: { water: 5 } } }} canApprove canRevokeApproval />))
    .not.toContain("إلغاء الاعتماد");
  const reopened = renderToStaticMarkup(<RequestDetails {...props} request={{ ...request, status: "submitted", approved: null }} canApprove canRevokeApproval />);
  expect(reopened).not.toContain("إلغاء الاعتماد");
  expect(reopened).toContain("اعتماد الكميات المحددة");
});

it("renders consumption cards only for enabled services, with their icons and booking percentages", () => {
  const base = sampleStaffData();
  base.season!.settings.services.water.enabled = true;
  base.season!.settings.services.audio.enabled = true;
  state.data["mawasim.staff"] = {
    ...base,
    capacity: [
      { service: "water", limit: 100, requested: 40, approved: 25, reserved: 25, available: 75 },
      { service: "audio", limit: 10, requested: 1, approved: 0, reserved: 0, available: 10 },
      { service: "maintenance", limit: 100, requested: 4, approved: 2, reserved: 2, available: 98 },
      { service: "fragrance", limit: 0, requested: 0, approved: 0, reserved: 0, available: 0 },
    ],
  };

  const html = renderToStaticMarkup(<MawasimStaff />);

  expect(html).toContain("<dt>السعة</dt>");
  expect(html).toContain("<dt>المطلوب القائم</dt>");
  expect(html).toContain("<dt>المحجوز من السعة</dt>");
  expect(html).toContain("<dt>المتبقي</dt>");
  expect(html).toContain("lucide-droplets");
  expect(html).toContain("lucide-volume2");
  expect(html).toContain('aria-label="الاستهلاك - سقيا الماء"');
  expect(html).toContain("width:25%");
  expect(html).toContain('aria-valuenow="25"');
  expect(html).toContain('aria-label="الاستهلاك - ضبط الصوتيات"');
  expect(html).not.toContain('aria-label="الاستهلاك - صيانة دورات المياه والكهرباء"');
  expect(html).not.toContain('aria-label="الاستهلاك - تعطير المسجد"');
});

it.each([false, true])("shows the exhausted service and the season status (all exhausted: %s)", allExhausted => {
  const data = sampleStaffData();
  data.season!.settings.services.water.enabled = true;
  data.season!.settings.services.audio.enabled = true;
  const audioReserved = allExhausted ? 1 : 0;
  state.data["mawasim.staff"] = {
    ...data,
    capacity: [
      { service: "water", limit: 100, requested: 100, approved: 100, reserved: 100, available: 0 },
      { service: "audio", limit: 1, requested: 1, approved: audioReserved, reserved: audioReserved, available: 1 - audioReserved },
    ],
  };

  const html = renderToStaticMarkup(<MawasimStaff />);

  expect(html).toContain("السعة والمتابعة");
  expect(html.match(/نفدت الكمية/g)).toHaveLength(allExhausted ? 2 : 1);
  expect(html).toContain(allExhausted ? "نفدت كل كميات الموسم" : "التسجيل مفتوح");
});

describe.each(["super_admin", "system_admin", "projects_office", "custom_role_test"])(
  "Mawasim UI permission boundaries for %s",
  role => {
    beforeEach(() => {
      state.role = role;
    });

    it("view-only hides 'إضافة موسم', 'إضافة أول موسم', and 'إعدادات الموسم' in both populated and empty states (ignoring stale session perms)", () => {
      state.permissions = ["mawasim.view"];
      // Populated state
      const populatedHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(populatedHtml).toContain("برنامج مواسم");
      expect(populatedHtml).toContain("عام 1448 هـ");
      expect(populatedHtml).toContain("السعة والمتابعة");
      expect(populatedHtml).not.toContain("إضافة موسم");
      expect(populatedHtml).not.toContain("إعدادات الموسم");
      expect(populatedHtml).not.toContain("إنشاء موسم جديد");
      expect(populatedHtml).not.toContain("افتح «إعدادات الموسم»");

      // Empty state (no seasons yet) - critical check!
      state.data["mawasim.staff"] = sampleStaffData(false);
      const emptyHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(emptyHtml).toContain("لا توجد مواسم محفوظة بعد");
      expect(emptyHtml).not.toContain("إضافة موسم");
      expect(emptyHtml).not.toContain("إضافة أول موسم");
      expect(emptyHtml).not.toContain("ابدأ بإنشاء موسم جديد");
      expect(emptyHtml).not.toContain("إنشاء موسم جديد");
    });

    it("shows 'إضافة موسم' / 'إضافة أول موسم' only when mawasim.create is granted", () => {
      state.permissions = ["mawasim.view", "mawasim.create"];
      const populatedHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(populatedHtml).toContain("إضافة موسم");
      expect(populatedHtml).not.toContain("إعدادات الموسم");

      state.data["mawasim.staff"] = sampleStaffData(false);
      const emptyHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(emptyHtml).toContain("إضافة أول موسم");
    });

    it("shows 'إعدادات الموسم' only when mawasim.manage is granted without exposing 'إضافة موسم'", () => {
      state.permissions = ["mawasim.view", "mawasim.manage"];
      const populatedHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(populatedHtml).toContain("إعدادات الموسم");
      expect(populatedHtml).not.toContain("إضافة موسم");

      state.data["mawasim.staff"] = sampleStaffData(false);
      const emptyHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(emptyHtml).not.toContain("إضافة أول موسم");
    });

    it("blocks view and stops queries when permissions are revoked or only wildcard exists", () => {
      for (const perms of [[], ["*"]]) {
        state.permissions = perms;
        state.queries = [];
        const staffHtml = renderToStaticMarkup(<MawasimStaff />);
        expect(staffHtml).toContain("ليس لديك صلاحية");
        expect(state.queries.find(q => q.path === "mawasim.staff")?.enabled).toBe(false);

        const reqHtml = renderToStaticMarkup(<Requests />);
        expect(reqHtml).not.toContain("/requests/seasonal");

        const createReqHtml = renderToStaticMarkup(<SeasonalRequestCreate />);
        expect(createReqHtml).toContain("ليس لديك صلاحية");
      }

      // Granting requests.create_seasonal_request shows the "برنامج مواسم" button in /requests for any role (not just super_admin)
      state.permissions = ["requests.view", "requests.create_seasonal_request"];
      const reqWithSeasonalPermHtml = renderToStaticMarkup(<Requests />);
      expect(reqWithSeasonalPermHtml).toContain("/requests/seasonal");
      expect(reqWithSeasonalPermHtml).toContain("برنامج مواسم");
      const createWithSeasonalPermHtml = renderToStaticMarkup(<SeasonalRequestCreate />);
      expect(createWithSeasonalPermHtml).not.toContain("ليس لديك صلاحية");
      expect(createWithSeasonalPermHtml).not.toContain("إدارة مواسم");
      expect(createWithSeasonalPermHtml).not.toContain("/mawasim");
      expect(createWithSeasonalPermHtml).toContain("تنبيه هام حول التسجيل");
      expect(createWithSeasonalPermHtml).toContain(
        "نؤكد على أن التسجيل الحالي لحصر الاحتياج فقط، وسيتم التواصل معكم بعد اكتمال الدعم واكتمال الشروط والمعايير.",
      );

      // Having only mawasim.view without requests.create_seasonal_request does NOT show the button on /requests
      state.permissions = ["requests.view", "mawasim.view"];
      const reqWithoutSeasonalPermHtml = renderToStaticMarkup(<Requests />);
      expect(reqWithoutSeasonalPermHtml).not.toContain("/requests/seasonal");
    });

    it("renders LinkedRequesterSummary with beneficiary details on SeasonalRequestCreate when linkedRequester exists", async () => {
      const { LinkedRequesterSummary } = await import("../client/src/pages/SeasonalRequestCreate");
      const html = renderToStaticMarkup(
        <LinkedRequesterSummary
          linkedRequester={{
            id: 42,
            name: "الشيخ خالد",
            phone: "0551234567",
            email: "khalid@example.com",
            requesterType: "imam",
          }}
        />,
      );
      expect(html).toContain("بيانات المستفيد المرتبط بالمسجد");
      expect(html).toContain("الشيخ خالد");
      expect(html).toContain("إمام");
      expect(html).toContain("0551234567");
      expect(html).toContain("khalid@example.com");

      expect(renderToStaticMarkup(<LinkedRequesterSummary linkedRequester={null} />)).toBe("");
    });

    it("view-only hides 'طلبات الموسم' section, while view_requests reveals it without approve actions, and approve_requests enables approval", () => {
      const base = sampleStaffData(true);
      const reqs: any[] = [
        {
          id: 11,
          seasonId: 10,
          mosqueId: 1,
          mosqueName: "جامع الفاروق",
          governorate: "عسير",
          mosqueCity: "أبها",
          applicantName: "عبدالله القحطاني",
          applicantPhone: "0500000011",
          applicantEmail: "abdullah@example.com",
          applicantNationalId: "1023456789",
          applicantCity: "أبها",
          applicantRequesterType: "imam",
          status: "submitted",
          requested: { water: 20 },
          approved: null,
          execution: null,
          snapshot: { city: "أبها", district: "المنسك", address: "طريق الملك", worshippers: 200, men: null, women: null },
          contact: { name: "إمام", phone: "0500000001" },
          hasPhotos: false,
        },
        {
          id: 12,
          seasonId: 10,
          mosqueId: 2,
          mosqueName: "مسجد السلام",
          governorate: "مكة المكرمة",
          mosqueCity: "جدة",
          status: "approved",
          scheduledFor: "2026-04-20",
          assignedTo: 5,
          assignee: "خالد العمري",
          requested: { water: 10 },
          approved: { water: 10 },
          execution: null,
          snapshot: { city: "جدة", district: "الروضة", address: "شارع 2", worshippers: 150, men: null, women: null },
          contact: { name: "إمام 2", phone: "0500000002" },
          hasPhotos: false,
        },
      ];
      state.data["mawasim.staff"] = { ...base, requests: reqs };

      // 1. mawasim.view only: seasons & capacity visible, طلبات الموسم section hidden
      state.permissions = ["mawasim.view"];
      const viewOnlyHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(viewOnlyHtml).toContain("برنامج مواسم");
      expect(viewOnlyHtml).toContain("السعة والمتابعة");
      expect(viewOnlyHtml).not.toContain("طلبات الموسم");
      expect(viewOnlyHtml).not.toContain("مراجعة الطلبات الموسمية واعتماد الكميات وحجز السعة");
      expect(viewOnlyHtml).not.toContain("جامع الفاروق");
      expect(viewOnlyHtml).not.toContain("تصفية حسب المحافظة");

      // 2. mawasim.view + mawasim.view_requests: طلبات الموسم section & filters visible, approval actions hidden
      state.permissions = ["mawasim.view", "mawasim.view_requests"];
      const html = renderToStaticMarkup(<MawasimStaff />);
      expect(html).toContain("طلبات الموسم");
      expect(html).toContain("توزيع طلبات برنامج مواسم");
      expect(html).toContain("توزيع الطلبات المسجلة في الموسم المحدد حسب المحافظة والمدينة");
      expect(html).toContain("عسير · أبها");
      expect(html).toContain("مكة المكرمة · جدة");
      expect(html).toContain('aria-label="بحث في طلبات الموسم"');
      expect(html).toContain("آلية البحث:");
      expect(html).toContain("رقم الطلب");
      expect(html).toContain("اسم الطلب");
      expect(html).toContain("اسم المسجد");
      expect(html).toContain("المحافظة");
      expect(html).toContain("المدينة");
      expect(html).toContain("تصفية حسب المحافظة");
      expect(html).toContain("تصفية حسب المدينة");
      expect(html).toContain("ترتيب الطلبات");
      expect(html).toContain("تصدير إلى Excel");
      expect(html).toContain("عسير · أبها · المنسك");
      expect(html).toContain("مكة المكرمة · جدة · الروضة");

      const detailsReadOnly = renderToStaticMarkup(
        <RequestDetails request={reqs[0]} season={base.season} canApprove={false} refresh={vi.fn()} />,
      );
      expect(detailsReadOnly).toContain("ملخص الخدمات والكميات");
      expect(detailsReadOnly).not.toContain("مراجعة الطلب والاعتماد وحجز السعة");
      expect(detailsReadOnly).not.toContain("اعتماد الكميات");
      expect(detailsReadOnly).not.toContain("الاعتذار عن الطلب");
      expect(detailsReadOnly).not.toContain("حذف الطلب");

      // 3. mawasim.approve_requests shows 'أمر العمل' on scheduled cards, approval action in details, and work-order document
      state.permissions = ["mawasim.view", "mawasim.view_requests", "mawasim.approve_requests"];
      const withApproveHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(withApproveHtml).toContain("مراجعة الطلبات الموسمية واعتماد الكميات وحجز السعة");
      expect(withApproveHtml).toContain("أمر العمل");
      expect(withApproveHtml).not.toContain('/mawasim/requests/10/12/print');

      const detailsApprove = renderToStaticMarkup(
        <RequestDetails
          request={reqs[0]}
          season={base.season}
          employees={base.employees}
          canApprove={true}
          canDelete={false}
          refresh={vi.fn()}
        />,
      );
      expect(detailsApprove).toContain("مراجعة الطلب والاعتماد وحجز السعة");
      expect(detailsApprove).toContain("اعتماد الكميات");
      expect(detailsApprove).toContain("الاعتذار عن الطلب");
      expect(detailsApprove).not.toContain("حذف الطلب");

      const detailsApproveAndDelete = renderToStaticMarkup(
        <RequestDetails
          request={reqs[0]}
          season={base.season}
          employees={base.employees}
          canApprove={true}
          canDelete={true}
          refresh={vi.fn()}
        />,
      );
      expect(detailsApproveAndDelete).toContain("حذف الطلب");

      const detailsDeleteOnlyOnCompleted = renderToStaticMarkup(
        <RequestDetails
          request={{ ...reqs[0], status: "approved" }}
          season={base.season}
          employees={base.employees}
          canApprove={false}
          canDelete={true}
          refresh={vi.fn()}
        />,
      );
      expect(detailsDeleteOnlyOnCompleted).toContain("حذف الطلب");
      expect(detailsDeleteOnlyOnCompleted).not.toContain("اعتماد الكميات");

      const scheduledReq = {
        ...reqs[0],
        status: "approved",
        scheduledFor: "2026-04-15",
        assignedTo: 5,
        assignee: "خالد العمري",
        approved: { water: 20 },
      };
      const printableReportHtml = renderToStaticMarkup(
        <MawasimScheduleReportDocument request={scheduledReq} season={base.season} orgSettings={null} />,
      );
      expect(printableReportHtml).toContain("أمر العمل — جدول تنفيذ طلب برنامج مواسم");
      expect(printableReportHtml).toContain("1. معلومات المستفيد (طالب الخدمة):");
      expect(printableReportHtml).toContain("2. معلومات المسجد وموعد التنفيذ:");
      expect(printableReportHtml).toContain("3. تفاصيل الخدمات والكميات المطلوبة:");
      expect(printableReportHtml).toContain("عبدالله القحطاني");
      expect(printableReportHtml).toContain("إمام");
      expect(printableReportHtml).toContain("1023456789");
      expect(printableReportHtml).toContain("جامع الفاروق");
      expect(printableReportHtml).toContain("2026-04-15");
      expect(printableReportHtml).toContain("سقيا الماء");
      expect(printableReportHtml).toContain("المكلّف بالتنفيذ:");
      expect(printableReportHtml).not.toContain("المكلّف بالتنفيذ / الحالة:");
      expect(printableReportHtml).not.toContain("مسؤول الجدولة / المكلّف بالتنفيذ:");
      expect(printableReportHtml).not.toContain("مدير الموسم / الاعتماد:");
      expect(printableReportHtml).not.toContain("التوقيع:");

      const excelPayload = buildSeasonalExcelPayload(reqs, base.season);
      expect(excelPayload.columns.map((c: any) => c.header)).toEqual([
        "رقم الطلب",
        "تاريخ الطلب",
        "اسم المسجد",
        "المحافظة",
        "المدينة",
        "الحي",
        "العنوان",
        "اسم طالب الخدمة",
        "صفة طالب الخدمة",
        "رقم جوال طالب الخدمة",
        "البريد الإلكتروني لطالب الخدمة",
        "رقم الهوية الوطنية لطالب الخدمة",
        "مدينة طالب الخدمة",
        "الخدمات والكميات المطلوبة",
        "الكميات المعتمدة",
        "الخدمات الإضافية",
        "حالة الطلب",
        "الملاحظات",
      ]);
      expect(excelPayload.rows[0]).toContain("عبدالله القحطاني");
      expect(excelPayload.rows[0]).toContain("إمام");
      expect(excelPayload.rows[0]).toContain("0500000011");
      expect(excelPayload.rows[0]).toContain("abdullah@example.com");
      expect(excelPayload.rows[0]).toContain("1023456789");
      expect(excelPayload.rows[0]).toContain("جامع الفاروق");
      expect(excelPayload.rows[0]).toContain("عسير");
      // Second row without registered applicant requesterType falls back to "-" for missing registered fields
      expect(excelPayload.rows[1]).toContain("إمام 2");
      expect(excelPayload.rows[1]).toContain("0500000002");
      expect(excelPayload.rows[1][8]).toBe("-");

      expect(
        filterAndSortSeasonRequests(reqs, {
          statusFilter: "all",
          governorateFilter: "عسير",
          cityFilter: "all",
          searchQuery: "",
          sortBy: "newest",
        }).map((r: any) => r.id),
      ).toEqual([11]);

      expect(
        filterAndSortSeasonRequests(reqs, {
          statusFilter: "all",
          governorateFilter: "all",
          cityFilter: "all",
          searchQuery: "",
          sortBy: "city_desc",
        }).map((r: any) => r.id),
      ).toEqual([12, 11]);

      expect(
        filterAndSortSeasonRequests(reqs, {
          statusFilter: "all",
          governorateFilter: "all",
          cityFilter: "all",
          searchQuery: "الفاروق ابها",
          sortBy: "newest",
        }).map((r: any) => r.id),
      ).toEqual([11]);

      expect(
        filterAndSortSeasonRequests(reqs, {
          statusFilter: "all",
          governorateFilter: "all",
          cityFilter: "all",
          searchQuery: "#12",
          sortBy: "newest",
        }).map((r: any) => r.id),
      ).toEqual([12]);

      expect(
        filterAndSortSeasonRequests(reqs, {
          statusFilter: "all",
          governorateFilter: "all",
          cityFilter: "all",
          searchQuery: "0500000002",
          sortBy: "newest",
        }),
      ).toEqual([]);
    });

    it("renders season manager field and assigned manager badge on /mawasim", () => {
      state.permissions = ["mawasim.view", "mawasim.create"];
      const staffHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(staffHtml).toContain("مدير الموسم: خالد العمري");

      const allServicesSettings = defaultSeasonalSettings();
      for (const s of Object.keys(allServicesSettings.services) as Array<keyof typeof allServicesSettings.services>) {
        allServicesSettings.services[s] = { ...allServicesSettings.services[s], enabled: true, capacity: 100 };
      }
      const editorHtml = renderToStaticMarkup(
        <SeasonEditor
          season={{ id: 10, hijriYear: 1448, title: "رمضان 1448", managerId: null, managerName: null, isOpen: true, settings: allServicesSettings }}
          employees={sampleStaffData(true).employees}
          onSave={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(editorHtml).toContain("تعيين مدير للموسم");
      expect(editorHtml).toContain("اختر مدير الموسم");
      expect(editorHtml).not.toContain("سقف المسجد");
      expect(editorHtml).toContain("الكمية المسموحة للمسجد (م²)");
      expect(editorHtml).toContain("كمية كراتين المياه المتاحة (كرتون)");
      expect(editorHtml).toContain("الكمية المسموحة للمسجد (مسجد)");
    });

    it("supports mawasim.view_assigned and renamed 'عرض كافة المواسم' permission metadata", () => {
      expect(MAWASIM_PERMISSIONS.find(p => p.id === "mawasim.view")?.nameAr).toBe("عرض كافة المواسم");
      expect(MAWASIM_PERMISSIONS.find(p => p.id === "mawasim.view_assigned")?.nameAr).toBe("عرض المواسم المسندة لك كمدير");

      expect(sectionPermissionSelection(["mawasim.view_assigned", "mawasim.manage", "mawasim.view_requests"])).toEqual([
        "mawasim.view_assigned",
        "mawasim.manage",
        "mawasim.view_requests",
      ]);
      expect(sectionPermissionSelection(["mawasim.manage", "mawasim.view_requests"])).toEqual([]);

      state.permissions = ["mawasim.view_assigned"];
      state.data["mawasim.staff"] = sampleStaffData(false);
      const assignedEmptyHtml = renderToStaticMarkup(<MawasimStaff />);
      expect(assignedEmptyHtml).toContain("لا توجد مواسم مسندة لك كمدير بعد");
    });

    it("renders extra services option only when allowExtraServices is enabled and renders season expenses on /mawasim", () => {
      const settings = defaultSeasonalSettings();
      const mosque = { id: 5, name: "جامع البر", city: "أبها", district: "المنسك", address: "الشارع العام", capacity: 300 };

      const portalFormHtml = renderToStaticMarkup(
        <MawasimRequestForm season={{ id: 10, settings }} mosque={mosque} capacity={[]} onSubmitted={vi.fn()} />,
      );
      expect(portalFormHtml).not.toContain("إضافة خدمة أخرى (تُقدّم عند توفر الدعم)");

      const staffFormHtml = renderToStaticMarkup(
        <MawasimRequestForm
          season={{ id: 10, settings }}
          mosque={mosque}
          capacity={[]}
          allowExtraServices
          onSubmitted={vi.fn()}
        />,
      );
      expect(staffFormHtml).toContain("إضافة خدمة أخرى (تُقدّم عند توفر الدعم)");
      expect(staffFormHtml).toContain(
        "يمكنك إضافة احتياجات أخرى للمسجد من الخدمات غير المتاحة ضمن الموسم الحالي، على أن يتم تنفيذها عند توفر الدعم اللازم.",
      );
      expect(staffFormHtml).toContain("إضافة خدمة أخرى");
      expect(staffFormHtml).not.toContain("اسم / وصف الخدمة");
      expect(staffFormHtml).not.toContain("المصرف على الموسم (ريال)");

      const allEnabledSettings = defaultSeasonalSettings();
      for (const s of Object.keys(allEnabledSettings.services) as Array<keyof typeof allEnabledSettings.services>) {
        allEnabledSettings.services[s] = { ...allEnabledSettings.services[s], enabled: true, capacity: 100, perMosqueLimit: 50 };
      }
      const allEnabledFormHtml = renderToStaticMarkup(
        <MawasimRequestForm
          season={{ id: 10, settings: allEnabledSettings }}
          mosque={mosque}
          capacity={[
            { service: "carpet", available: 100 },
            { service: "water", available: 100 },
            { service: "maintenance", available: 100 },
          ]}
          allowExtraServices
          onSubmitted={vi.fn()}
        />,
      );
      expect(allEnabledFormHtml).not.toContain("إضافة خدمة أخرى (تُقدّم عند توفر الدعم)");
      expect(allEnabledFormHtml).not.toContain("سقف المسجد:");
      expect(allEnabledFormHtml).toContain("الكمية المسموحة للمسجد: ٠٫٥ م²");
      expect(allEnabledFormHtml).toContain("كمية كراتين المياه المتاحة: ٥٠ كرتون");
      expect(allEnabledFormHtml).toContain("لطلب سقيا الماء، أدخل عدد الكراتين مباشرةً.");
      expect(allEnabledFormHtml).toContain('placeholder="عدد الكراتين"');
      expect(allEnabledFormHtml).toContain("تظهر حقول قياسات المصليات أسفل الخدمات عند الاختيار.");
      expect(allEnabledFormHtml).not.toContain("قياسات المصليات لغسيل الفرش");
      expect(allEnabledFormHtml).toContain("تُطلب الصيانة بحسب حاجة المسجد، ولا توجد كمية محددة للمسجد.");
      expect(allEnabledFormHtml).not.toContain("٥٠ مسجد");

      const base = sampleStaffData(true);
      state.permissions = ["mawasim.view", "mawasim.view_requests"];
      state.data["mawasim.staff"] = {
        ...base,
        extraExpenses: {
          totalHalalas: 250_000,
          approvedHalalas: 150_000,
          pendingHalalas: 100_000,
          items: [
            {
              id: "ex-1",
              category: "audio",
              title: "توفير صوتيات",
              quantity: 1,
              unit: "مسجد",
              costHalalas: 150_000,
              notes: "مطلوب لصلاة التراويح",
              requestId: 11,
              mosqueName: "جامع الفاروق",
              requestStatus: "approved",
            },
            { id: "ex-2", category: "audio", title: "ضبط المكبرات", quantity: 2, unit: "مسجد", requestId: 12, mosqueName: "جامع النور" },
            { id: "ex-3", category: "audio", title: "ميكروفونات", quantity: 4, unit: "جهاز", requestId: 13, mosqueName: "جامع السلام" },
            { id: "ex-4", category: "other", title: "تركيب المظلات", quantity: 2, unit: "مظلة", requestId: 14, mosqueName: "جامع السلام" },
            { id: "ex-5", category: "other", title: "تهيئة المدخل", quantity: 1, unit: "مدخل", requestId: 15, mosqueName: "جامع النور" },
          ],
        },
        requests: [
          {
            id: 11,
            seasonId: 10,
            mosqueName: "جامع الفاروق",
            status: "approved",
            createdAt: "2026-04-01T10:00:00Z",
            scheduledFor: "2026-04-15",
            assignedTo: 5,
            assignee: "خالد العمري",
            governorate: "عسير",
            mosqueCity: "أبها",
            snapshot: { city: "أبها", district: "المنسك", address: "الشارع العام", worshippers: 250 },
            contact: { name: "عبدالله القحطاني", phone: "0500000011" },
            requested: { water: 20 },
            approved: { water: 20 },
            extraServices: [
              {
                id: "ex-1",
                category: "audio",
                title: "توفير صوتيات",
                quantity: 1,
                unit: "مسجد",
                costHalalas: 150_000,
              },
            ],
          },
        ],
      };
      const staffHtml = renderToStaticMarkup(<MawasimStaff />);
      const extraCards = staffHtml.match(/<section aria-labelledby="mawasim-extra-services-title"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? "";
      expect(extraCards).toContain("الخدمات الإضافية");
      expect(extraCards.match(/ضبط الصوتيات \/ صوتيات/g)).toHaveLength(1);
      expect(extraCards).toContain("<bdi>٣</bdi> مسجد");
      expect(extraCards).toContain("<bdi>٤</bdi> جهاز");
      expect(extraCards).toContain("تركيب المظلات");
      expect(extraCards).toContain("تهيئة المدخل");
      expect(extraCards).not.toContain("جامع الفاروق");
      expect(extraCards).not.toContain("جامع النور");
      expect(extraCards).not.toContain("مطلوب لصلاة التراويح");
      expect(extraCards).not.toContain("/mawasim/requests/");
      expect(staffHtml).not.toContain("مصارف الموسم الإضافية");
      expect(staffHtml).not.toContain("إجمالي المصارف:");
      expect(staffHtml).not.toContain("ر.س");

      const detailsWithExtraHtml = renderToStaticMarkup(
        <RequestDetails
          request={(state.data["mawasim.staff"] as any).requests[0]}
          season={base.season}
          canApprove={false}
          refresh={vi.fn()}
        />,
      );
      expect(detailsWithExtraHtml).toContain("خدمات إضافية مرفقة (مصرف على الموسم)");
      expect(detailsWithExtraHtml).not.toContain("إضافة خدمة إضافية");
      expect(detailsWithExtraHtml).not.toContain("إجمالي المصرف:");
      expect(detailsWithExtraHtml).not.toContain("ر.س");

      const detailsWithApproveHtml = renderToStaticMarkup(
        <RequestDetails
          request={(state.data["mawasim.staff"] as any).requests[0]}
          season={base.season}
          canApprove={true}
          canRevokeApproval={true}
          tab={{ active: "services", onChange: vi.fn() }}
          refresh={vi.fn()}
        />,
      );
      expect(detailsWithApproveHtml).not.toContain("إضافة خدمة إضافية");

      const submittedReviewHtml = renderToStaticMarkup(
        <RequestDetails
          request={{ ...(state.data["mawasim.staff"] as any).requests[0], status: "submitted", approved: null }}
          season={base.season}
          canApprove={true}
          tab={{ active: "services", onChange: vi.fn() }}
          refresh={vi.fn()}
        />,
      );
      expect(submittedReviewHtml).not.toContain("إضافة خدمات إضافية للطلب");
      expect(submittedReviewHtml).not.toContain("إضافة خدمة إضافية");

      const completedHtml = renderToStaticMarkup(
        <RequestDetails
          request={{ ...(state.data["mawasim.staff"] as any).requests[0], status: "completed" }}
          season={base.season}
          canApprove={true}
          canRevokeApproval={true}
          refresh={vi.fn()}
        />,
      );
      expect(completedHtml).not.toContain("إضافة خدمة إضافية");

      const workOrderHtml = renderToStaticMarkup(
        <MawasimScheduleReportDocument
          request={(state.data["mawasim.staff"] as any).requests[0]}
          season={base.season}
          orgSettings={null}
        />,
      );
      expect(workOrderHtml).toContain("خدمات إضافية مرفقة (مصرف للموسم)");
      expect(workOrderHtml).toContain("توفير صوتيات");
    });

    it("renders RequestDetails sections in logical top-to-bottom operational order", () => {
      const base = sampleStaffData(true);
      const sampleReq = {
        id: 11,
        seasonId: 10,
        mosqueName: "جامع الفاروق",
        status: "approved" as const,
        createdAt: "2026-04-01T10:00:00Z",
        scheduledFor: "2026-04-15",
        assignedTo: 5,
        assignee: "فريق التنفيذ",
        reviewNote: "اعتماد أولي",
        specialRequest: "تنسيق مع إمام المسجد",
        governorate: "عسير",
        mosqueCity: "أبها",
        snapshot: {
          city: "أبها",
          district: "المنسك",
          address: "الشارع العام",
          worshippers: 250,
          men: { lengthCm: 1200, widthCm: 800 },
        },
        contact: { name: "عبدالله القحطاني", phone: "0500000011", reason: "قرب رمضان" },
        requested: { carpet: 20, water: 10 },
        approved: { carpet: 20 },
        hasPhotos: true,
        extraServices: [
          {
            id: "ex-order",
            category: "maintenance" as const,
            title: "صيانة عاجلة",
            quantity: 1,
            unit: "خدمة",
            costHalalas: 50_000,
          },
        ],
      };
      const orderedHtml = renderToStaticMarkup(
        <RequestDetails
          request={sampleReq}
          season={base.season}
          canApprove={true}
          canRevokeApproval={true}
          canScheduleExecution={true}
          canIssueClosingOrder={true}
          canDelete={true}
          refresh={vi.fn()}
        />,
      );

      const headerBarIndex = orderedHtml.indexOf("ملخص الطلب والإجراءات الرئيسية");
      const infoIndex = orderedHtml.indexOf("بيانات الموقع والقياسات");
      const servicesIndex = orderedHtml.indexOf("ملخص الخدمات والكميات");
      const extrasIndex = orderedHtml.indexOf("خدمات إضافية مرفقة (مصرف على الموسم)");
      const executionIndex = orderedHtml.indexOf("تفاصيل التنفيذ والإغلاق");

      expect(headerBarIndex).toBeGreaterThan(-1);
      expect(infoIndex).toBeGreaterThan(headerBarIndex);
      expect(servicesIndex).toBeGreaterThan(infoIndex);
      expect(extrasIndex).toBeGreaterThan(servicesIndex);
      expect(executionIndex).toBeGreaterThan(extrasIndex);
      expect(orderedHtml).not.toContain("تفاصيل التنفيذ والجدولة");
      expect(orderedHtml).not.toContain("المرفقات والسجل");
    });

    it("renders skeleton loading UI on request details and season settings pages", () => {
      state.permissions = ["mawasim.view_requests", "mawasim.manage"];
      state.params = { seasonId: "10", requestId: "12" };
      state.loadingPaths = ["mawasim.workOrder", "mawasim.staff"];

      const detailsLoadingHtml = renderToStaticMarkup(<MawasimRequestDetailsPage />);
      expect(detailsLoadingHtml).toContain('role="status"');
      expect(detailsLoadingHtml).toContain("جارٍ تحميل تفاصيل الطلب…");
      expect(detailsLoadingHtml).toContain('data-slot="skeleton"');

      const settingsLoadingHtml = renderToStaticMarkup(<MawasimSettingsPage />);
      expect(settingsLoadingHtml).toContain('role="status"');
      expect(settingsLoadingHtml).toContain("جارٍ تحميل إعدادات الموسم…");
      expect(settingsLoadingHtml).toContain('data-slot="skeleton"');
    });

    it("organizes RequestDetails into mosque/requester info, services, execution, and settings tabs", () => {
      const base = sampleStaffData(true);
      const req = {
        id: 136,
        seasonId: 10,
        mosqueName: "طلب تجريبي _9",
        linkedMosqueName: "جامع السلام بحي السلام",
        status: "approved" as const,
        createdAt: "2026-04-01T10:00:00Z",
        scheduledFor: "2026-04-15",
        governorate: "منطقة عسير",
        mosqueCity: "أبها",
        snapshot: { city: "أبها", district: "السلام", address: "الشارع العام", worshippers: 300 },
        contact: { name: "عبدالله القحطاني", phone: "0500000011" },
        requested: { water: 20 },
        approved: { water: 20 },
      };

      const adminHtml = renderToStaticMarkup(
        <RequestDetails
          request={req}
          season={base.season}
          canApprove={true}
          canRevokeApproval={true}
          canDelete={true}
          refresh={vi.fn()}
        />,
      );
      expect(adminHtml).toContain('role="tablist"');
      expect(adminHtml).toContain('id="mawasim-tab-info"');
      expect(adminHtml).toContain('id="mawasim-tab-services"');
      expect(adminHtml).toContain('id="mawasim-tab-execution"');
      expect(adminHtml).not.toContain('id="mawasim-tab-attachments"');
      expect(adminHtml).toContain('id="mawasim-tab-settings"');
      expect(adminHtml).toContain("جامع السلام بحي السلام");
      for (const color of ["teal", "sky", "indigo", "violet"]) {
        expect(adminHtml).toContain(`bg-${color}-500/${color === "teal" ? 12 : 5} `);
        expect(adminHtml).toContain(`var(--background)_97%,var(--color-${color}-500)`);
      }
      expect(adminHtml).toContain("aria-[selected=false]:[&amp;&gt;span]:text-muted-foreground");

      const settingsPanel = adminHtml.slice(adminHtml.indexOf('id="mawasim-panel-settings"'));
      expect(settingsPanel).toContain("إلغاء الاعتماد");
      expect(settingsPanel).toContain("حذف الطلب");
      expect(settingsPanel).not.toContain("طباعة أمر العمل");

      const deleteOnly = renderToStaticMarkup(
        <RequestDetails request={req} season={base.season} canApprove={false} canDelete refresh={vi.fn()} />,
      );
      expect(deleteOnly).toContain("حذف الطلب");
      expect(deleteOnly).not.toContain("إعدادات الاعتماد");

      const readOnlyHtml = renderToStaticMarkup(
        <RequestDetails
          request={req}
          season={base.season}
          canApprove={false}
          canRevokeApproval={false}
          canDelete={false}
          refresh={vi.fn()}
        />,
      );
      expect(readOnlyHtml).not.toContain('id="mawasim-tab-settings"');
      expect(readOnlyHtml).not.toContain("المرفقات وصور المصليات");

      const submittedHtml = renderToStaticMarkup(
        <RequestDetails
          request={{ ...req, status: "submitted", approved: null, scheduledFor: null }}
          season={base.season}
          canApprove={true}
          refresh={vi.fn()}
        />,
      );
      expect(submittedHtml).toContain("لا توجد أوامر تنفيذ أو جدولة حالياً");
      expect(submittedHtml).not.toContain("خدمة أخرى");
      expect(submittedHtml).not.toContain("اسم / وصف الخدمة");
      expect(submittedHtml).not.toContain("ملاحظات (اختياري)");
    });
  },
);
