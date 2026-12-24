import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { defaultSeasonalSettings } from "../shared/mawasim";

const state = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0, approve: vi.fn(), revoke: vi.fn(), addExtra: vi.fn(), reschedule: vi.fn(), closeOrder: vi.fn(), onSuccess: null as ((data: unknown, input: unknown) => void) | null, onExtraSaved: null as ((data: unknown, input: unknown) => Promise<void>) | null }));
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = state.cursor++;
    if (!(index in state.values)) state.values[index] = typeof initial === "function" ? initial() : initial;
    return [state.values[index], (value: unknown) => {
      state.values[index] = typeof value === "function" ? value(state.values[index]) : value;
    }];
  },
  useRef: () => ({ current: null }),
  useMemo: (factory: () => unknown) => factory(),
  useEffect: () => undefined,
}));
vi.mock("@/lib/trpc", () => ({ trpc: { mawasim: {
  photos: { useQuery: () => ({}) },
  review: { useMutation: (options: { onSuccess: typeof state.onSuccess }) => {
    state.onSuccess = options.onSuccess;
    return { mutate: state.approve, isPending: false };
  } },
  addExtraServices: { useMutation: (options: { onSuccess: typeof state.onExtraSaved }) => {
    state.onExtraSaved = options.onSuccess;
    return { mutate: state.addExtra, isPending: false };
  } },
  revokeApproval: { useMutation: () => ({ mutate: state.revoke, isPending: false }) },
  deleteRequest: { useMutation: () => ({ isPending: false }) },
  rescheduleExecution: { useMutation: () => ({ mutate: state.reschedule, isPending: false }) },
  cancelWorkOrder: { useMutation: () => ({ isPending: false }) },
  closeWorkOrder: { useMutation: () => ({ mutate: state.closeOrder, isPending: false }) },
} } }));

function elements(node: React.ReactNode): React.ReactElement<any>[] {
  return React.Children.toArray(node).flatMap(child => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return [];
    const childContent = typeof child.type === "function" && ["MawasimExtraServicesEditor", "CloseWorkOrderModal"].includes(child.type.name)
      ? (child.type as any)(child.props)
      : child.props.children;
    return [child, ...elements(childContent)];
  });
}

function text(node: React.ReactNode): string {
  return React.Children.toArray(node).map(child => React.isValidElement<{ children?: React.ReactNode }>(child)
    ? text(child.props.children) : String(child)).join("");
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  state.values = [];
  state.cursor = 0;
  state.approve.mockClear();
  state.revoke.mockClear();
  state.addExtra.mockClear();
  state.reschedule.mockClear();
  state.closeOrder.mockClear();
});

it("blocks unpriced closures and calculates from season settings without a price input", async () => {
  const { MawasimWorkOrdersSection } = await import("../client/src/components/MawasimWorkflowModals");
  const props: Parameters<typeof MawasimWorkOrdersSection>[0] = {
    request: {
      id: 129, seasonId: 1, mosqueName: "جامع النور", status: "scheduled", requested: {},
      snapshot: { city: "أبها", district: "المنسك", address: "", worshippers: 100 },
      extraServices: [{ id: "repair", title: "صيانة إضافية", category: "maintenance", quantity: 2, unit: "مسجد", costHalalas: 0 }],
      workOrders: [{ id: "order-129", orderNumber: "WO-129-01", scheduledFor: "2026-12-22", timeSlot: "morning_early",
        status: "scheduled", services: [], extraServiceIds: ["repair"], createdAt: "2026-12-22" }],
    },
    season: { id: 1, title: "رمضان", hijriYear: 1448, managerId: null, settings: defaultSeasonalSettings() },
    employees: [], canIssueClosingOrder: true, canIssueDisbursement: false, refresh: vi.fn(),
  };
  const render = () => {
    state.cursor = 0;
    return elements(MawasimWorkOrdersSection(props));
  };
  const open = () => render().find(element => element.props.onClick && text(element) === "رفع تقرير الإغلاق")!.props.onClick();
  const save = () => render().find(element => element.props.onClick && text(element) === "حفظ تقرير الإغلاق الفعلي")!;
  open();
  expect(render().some(element => element.props.inputMode === "decimal")).toBe(false);
  expect(render().some(element => element.props.role === "alert" && text(element).includes("صيانة إضافية"))).toBe(true);
  expect(save().props.disabled).toBe(true);
  save().props.onClick();
  expect(state.closeOrder).not.toHaveBeenCalled();

  props.season.settings.services.maintenance.unitPriceHalalas = 12525;
  state.values = [];
  open();
  expect(save().props.disabled).toBe(false);
  expect(render().some(element => text(element).includes((250.5).toLocaleString("ar-SA")))).toBe(true);
  save().props.onClick();
  expect(state.closeOrder).toHaveBeenCalledWith(expect.objectContaining({
    items: [expect.objectContaining({ actualQuantity: 2 })],
  }));
  const [submitted] = state.closeOrder.mock.calls[0][0].items;
  expect(submitted).not.toHaveProperty("unitPriceSar");
  expect(submitted).not.toHaveProperty("actualAmountSar");
});

it("waits for confirmation before approving and shows a receipt only after success", async () => {
  const { RequestDetails, MawasimApprovalReceipt } = await import("../client/src/pages/MawasimStaff");
  const request = {
    id: 93, seasonId: 10, mosqueName: "مسجد النور", status: "submitted", contact: { name: "إمام تجريبي" },
    requested: { water: 20 }, snapshot: { city: "أبها", worshippers: 100 },
  } as Parameters<typeof RequestDetails>[0]["request"];
  const season = { id: 10, settings: defaultSeasonalSettings() } as Parameters<typeof RequestDetails>[0]["season"];
  const onApproved = vi.fn();
  const refresh = vi.fn();
  const render = () => {
    state.cursor = 0;
    return RequestDetails({ request, season, canApprove: true, onApproved, refresh });
  };
  const approveButton = elements(render()).find(element => element.props.onClick && text(element) === "اعتماد الكميات المحددة");
  expect(approveButton).toBeDefined();
  approveButton!.props.onClick();
  expect(state.approve).not.toHaveBeenCalled();
  const confirmation = elements(render()).find(element => element.props.open === true && text(element).includes("تأكيد اعتماد الخدمات"));
  expect(text(confirmation)).toContain("٢٠ كرتون");
  elements(confirmation).find(element => element.props.onClick && text(element) === "تأكيد الاعتماد")!.props.onClick();
  expect(state.approve).toHaveBeenCalledWith(expect.objectContaining({ requestId: 93, approved: { water: 20 } }));
  expect(onApproved).not.toHaveBeenCalled();
  const changes = { status: "approved", approved: { water: 20 } };
  state.onSuccess?.(changes, state.approve.mock.calls[0][0]);
  expect(onApproved).toHaveBeenCalledOnce();
  expect(refresh).toHaveBeenCalledOnce();
  expect(refresh).toHaveBeenCalledWith(changes);
  expect(elements(render()).some(element => element.props.open === true)).toBe(false);
  const receipt = MawasimApprovalReceipt({ receipt: { id: 93, mosqueName: request.mosqueName }, onClose: vi.fn() });
  expect(receipt.props.open).toBe(true);
  expect(text(receipt)).toContain("تم الاعتماد بنجاح");
  expect(text(receipt)).toContain("#93");
});

it("offers only requested services for review and approves additional water as an extra", async () => {
  const { RequestDetails } = await import("../client/src/pages/MawasimStaff");
  const waterExtra = { id: "extra-water", category: "water" as const, title: "سقيا الماء", quantity: 10, unit: "كرتون", costHalalas: 0 };
  let request = {
    id: 145, seasonId: 2, mosqueName: "مسجد النور", status: "submitted", contact: { name: "إمام تجريبي" },
    requested: { carpet: 200_000, maintenance: 1 }, specialRequest: "تنسيق تنفيذ الخدمات",
    snapshot: { city: "أبها", worshippers: 100, men: { lengthCm: 4000, widthCm: 5000 } },
  } as Parameters<typeof RequestDetails>[0]["request"];
  const season = { id: 2, settings: defaultSeasonalSettings() } as Parameters<typeof RequestDetails>[0]["season"];
  const render = () => {
    state.cursor = 0;
    return elements(RequestDetails({ request, season, canApprove: true, refresh: vi.fn() }));
  };
  const review = () => render().find(el => el.props["aria-label"] === "اعتماد خدمات الطلب");
  expect(text(review())).toContain("غسيل الفرش");
  expect(text(review())).toContain("صيانة دورات المياه والكهرباء");
  expect(text(review())).not.toMatch(/سقيا الماء|ضبط الصوتيات|تعطير المسجد/);

  request = {
    ...request,
    extraServices: [waterExtra],
    serviceApprovals: { extraServices: { [waterExtra.id]: { status: "pending" } } },
  };
  expect(text(review()).match(/سقيا الماء/g)).toHaveLength(1);
  expect(elements(review()).find(el => el.props.id === "approved-quantity-extra-water")?.props.value).toBe(10);
  render().find(el => el.props.onClick && text(el) === "اعتماد الكميات المحددة")!.props.onClick();
  render().find(el => el.props.onClick && text(el) === "تأكيد الاعتماد")!.props.onClick();
  expect(state.approve).toHaveBeenCalledWith({
    requestId: 145,
    seasonId: 2,
    approved: { carpet: 200_000, maintenance: 1 },
    approvedExtraServiceIds: [waterExtra.id],
    note: "",
  });
});

it("allows projects office to save only quantities that actually changed", async () => {
  const { RequestDetails } = await import("../client/src/pages/MawasimStaff");
  const request = {
    id: 93, seasonId: 10, mosqueName: "مسجد النور", status: "approved", contact: { name: "إمام تجريبي" },
    requested: { water: 20 }, approved: { water: 20 }, snapshot: { city: "أبها", worshippers: 100 },
  } as Parameters<typeof RequestDetails>[0]["request"];
  const season = { id: 10, settings: defaultSeasonalSettings() } as Parameters<typeof RequestDetails>[0]["season"];
  const render = () => {
    state.cursor = 0;
    return elements(RequestDetails({ request, season, canApprove: true, canAdjustQuantities: true, refresh: vi.fn() }));
  };
  const saveButton = () => render().find(element => element.props.onClick && text(element) === "حفظ الكميات المحددة")!;
  expect(saveButton()).toBeUndefined();
  render().find(element => element.props.onClick && text(element) === "تعديل الكميات المعتمدة")!.props.onClick();
  expect(saveButton().props.disabled).toBe(true);
  render().find(element => element.props.onCheckedChange)!.props.onCheckedChange(true);
  expect(saveButton().props.disabled).toBe(true);
  const changeQuantity = (value: string) => render().find(element => element.props.type === "number")!.props.onChange({ target: { value } });
  changeQuantity("0");
  expect(saveButton().props.disabled).toBe(true);
  changeQuantity("21");
  const save = saveButton();
  expect(save.props.disabled).toBe(false);
  save.props.onClick();
  render().find(element => element.props.onClick && text(element) === "تأكيد الاعتماد")!.props.onClick();
  expect(state.approve).toHaveBeenCalledWith(expect.objectContaining({ requestId: 93, approved: { water: 21 } }));
});

it("shows just one time field and submits a new execution time without an end time", async () => {
  const { RescheduleExecutionDialog } = await import("../client/src/components/MawasimWorkflowModals");
  const render = () => {
    state.cursor = 0;
    return elements(RescheduleExecutionDialog({
      request: { id: 93, seasonId: 10 } as Parameters<typeof RescheduleExecutionDialog>[0]["request"],
      order: { id: "wo_93_1", orderNumber: "WO-93-01", scheduledFor: "2026-04-20", timeSlot: "morning_early" } as Parameters<typeof RescheduleExecutionDialog>[0]["order"],
      onClose: vi.fn(), refresh: vi.fn(),
    }));
  };
  const fields = render().filter(element => element.props.type === "time");
  expect(fields).toHaveLength(1);
  expect(fields[0].props.value).toBe("07:00");
  fields[0].props.onChange({ target: { value: "09:00" } });
  render().find(element => element.type === "form")!.props.onSubmit({ preventDefault: vi.fn() });
  expect(state.reschedule).toHaveBeenCalledWith({
    seasonId: 10, requestId: 93, workOrderId: "wo_93_1", scheduledFor: "2026-04-20", startTime: "09:00",
  });
});

it("edits and revokes approval without an add-service form", async () => {
  const { RequestDetails } = await import("../client/src/pages/MawasimStaff");
  const existingExtra = { id: "ex_1", category: "audio" as const, title: "ضبط الصوتيات", quantity: 1, unit: "مسجد", costHalalas: 0 };
  const request = {
    id: 93, seasonId: 10, mosqueName: "مسجد النور", status: "approved", contact: { name: "إمام تجريبي" },
    requested: { water: 20 }, approved: { water: 20 }, extraServices: [existingExtra],
    serviceApprovals: { services: { maintenance: { status: "pending" } } },
    snapshot: { city: "أبها", worshippers: 100 },
  } as Parameters<typeof RequestDetails>[0]["request"];
  const season = { id: 10, settings: defaultSeasonalSettings() } as Parameters<typeof RequestDetails>[0]["season"];
  const render = () => {
    state.cursor = 0;
    return elements(RequestDetails({ request, season, canApprove: true, canRevokeApproval: true, canAdjustQuantities: true, refresh: vi.fn() }));
  };

  expect(render().some(element => element.props.onClick && text(element) === "إضافة خدمة إضافية")).toBe(false);
  render().find(element => element.props.id === "mawasim-tab-settings")!.props.onClick();
  render().find(element => element.props.onClick && text(element) === "إضافة خدمة إضافية")!.props.onClick();
  render().find(element => element.props.id === "mawasim-tab-services")!.props.onClick();
  render().find(element => element.props.onClick && text(element) === "تعديل الكميات المعتمدة")!.props.onClick();
  expect(render().some(element => element.props.onClick && text(element) === "إضافة خدمة إضافية")).toBe(false);

  const qtyInputs = () => render().filter(el => el.props.type === "number");
  render().find(el => el.props.onCheckedChange)!.props.onCheckedChange(true);
  qtyInputs()[0].props.onChange({ target: { value: "21" } });
  render().find(element => element.props.onClick && text(element) === "حفظ الكميات المحددة")!.props.onClick();
  render().find(element => element.props.onClick && text(element) === "تأكيد الاعتماد")!.props.onClick();
  expect(state.approve).toHaveBeenCalledWith({
    requestId: 93,
    seasonId: 10,
    approved: { water: 21 },
    approvedExtraServiceIds: [],
    note: "",
  });
  expect(state.addExtra).not.toHaveBeenCalled();

  state.values = [];
  render().find(element => element.props.onClick && text(element).includes("إلغاء الاعتماد"))!.props.onClick();
  const revokeDialog = () => render().find(el => el.props.open === true && text(el).includes("تأكيد إلغاء الاعتماد"))!;
  expect(text(revokeDialog())).not.toContain("إضافة خدمة إضافية");
  elements(revokeDialog()).find(el => el.props.onClick && text(el) === "تأكيد إلغاء الاعتماد")!.props.onClick();
  expect(state.revoke).toHaveBeenCalledWith({ seasonId: 10, requestId: 93 });
});

it("adds extra services from settings and edits their saved quantities in the approval tab", async () => {
  const { RequestDetails } = await import("../client/src/pages/MawasimStaff");
  const quantities = { water: 20, maintenance: 1, audio: 1 };
  let request = {
    id: 144, seasonId: 2, mosqueName: "مسجد النور", status: "scheduled", contact: { name: "إمام تجريبي" },
    requested: quantities, approved: quantities, snapshot: { city: "أبها", worshippers: 100 },
  } as Parameters<typeof RequestDetails>[0]["request"];
  const season = { id: 2, settings: defaultSeasonalSettings() } as Parameters<typeof RequestDetails>[0]["season"];
  const refresh: Parameters<typeof RequestDetails>[0]["refresh"] = changes => {
    request = { ...request, ...changes };
  };
  const render = () => {
    state.cursor = 0;
    return elements(RequestDetails({ request, season, canApprove: true, refresh }));
  };
  expect(render().some(el => el.props.onClick && text(el) === "إضافة خدمة إضافية")).toBe(false);
  render().find(el => el.props.id === "mawasim-tab-settings")!.props.onClick();
  render().find(el => el.props.onClick && text(el) === "إضافة خدمة إضافية")!.props.onClick();
  render().find(el => el.props.onValueChange && el.props.value === "carpet")!.props.onValueChange("fragrance");
  render().find(el => el.props.id?.endsWith("-quantity"))!.props.onChange({ target: { value: "7.25" } });
  const summary = () => text(render().find(el => el.props.id === "mawasim-services-summary"));
  expect(summary()).not.toContain("تعطير المسجد");
  render().find(el => el.props.onClick && text(el) === "حفظ الخدمات الإضافية")!.props.onClick();
  expect(state.addExtra).toHaveBeenCalledOnce();
  const [submitted] = state.addExtra.mock.calls[0];
  expect(submitted).toEqual({
    seasonId: 2,
    requestId: 144,
    extraServices: [{ id: expect.any(String), category: "fragrance", title: "تعطير المسجد", quantity: 7.25, unit: "مسجد", costHalalas: 0 }],
  });
  const saved = submitted.extraServices[0];
  await state.onExtraSaved?.({ extraServices: [saved], serviceApprovals: { extraServices: { [saved.id]: { status: "pending" } } } }, submitted);
  expect(summary()).toContain("7.25 مسجد");
  expect(render().find(el => el.props.id === "mawasim-tab-services")?.props["aria-selected"]).toBe(true);
  expect(render().some(el => el.props.onClick && text(el) === "إضافة خدمة إضافية")).toBe(false);
  const review = text(render().find(el => el.props["aria-label"] === "اعتماد خدمات الطلب"));
  expect(review).toContain("استكمال اعتماد الخدمات المؤجلة");
  expect(review).toContain("تعطير المسجد");
  const quantityInput = () => render().find(el => el.props.id === `approved-quantity-${saved.id}`)!;
  const approvalButton = () => render().find(el => el.props.onClick && text(el) === "اعتماد الخدمات المؤجلة المحددة")!;
  expect(quantityInput().props.value).toBe(7.25);
  quantityInput().props.onChange({ target: { value: "0" } });
  expect(approvalButton().props.disabled).toBe(true);
  quantityInput().props.onChange({ target: { value: "9.5" } });
  approvalButton().props.onClick();
  expect(text(render().find(el => el.props.open && text(el).includes("تأكيد اعتماد الخدمات")))).toContain("٩٫٥ مسجد");
  render().find(el => el.props.onClick && text(el) === "تأكيد الاعتماد")!.props.onClick();
  expect(state.approve).toHaveBeenCalledWith(expect.objectContaining({
    approved: {},
    approvedExtraServiceIds: [saved.id],
    approvedExtraServiceQuantities: { [saved.id]: 9.5 },
  }));
});
