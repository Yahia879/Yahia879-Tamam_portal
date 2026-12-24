import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { MawasimSettlementCard } from "../client/src/features/mawasim/components/MawasimSettlementCard";
import { completeSettlementSelection, readSettlementSelection } from "../client/src/features/mawasim/utils/settlementSelection";

const state = vi.hoisted(() => ({ values: [] as unknown[], index: 0, navigate: vi.fn() }));

vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = state.index++;
    if (!(index in state.values)) state.values[index] = typeof initial === "function" ? initial() : initial;
    return [state.values[index], (next: unknown) => {
      state.values[index] = typeof next === "function" ? next(state.values[index]) : next;
    }];
  },
}));
vi.mock("wouter", () => ({ useLocation: () => ["/mawasim", state.navigate] }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 7 } }) }));
vi.mock("@/lib/trpc", () => ({ trpc: { mawasim: { settlementCandidates: { useQuery: () => ({
  isSuccess: true,
  isFetching: false,
  data: [
    { requestId: 10, workOrderId: "live", orderNumber: "WO-10", selectable: true, paymentPreview: false, amountHalalas: 25025 },
    { requestId: 11, workOrderId: "demo", orderNumber: "WO-DEMO-11", selectable: true, paymentPreview: true, amountHalalas: 48050 },
    { requestId: 12, workOrderId: "pending", orderNumber: "WO-12", selectable: false, paymentPreview: false, pending: true, amountHalalas: 25000 },
  ].map(row => ({ ...row, quantities: { carpet: 500 }, linkedPayments: [] })),
}) } } } }));

type Element = React.ReactElement<{
  children?: React.ReactNode;
  [key: string]: any;
}>;

function elements(node: React.ReactNode): Element[] {
  return React.Children.toArray(node).flatMap(child => React.isValidElement(child)
    ? [child as Element, ...elements((child as Element).props.children)] : []);
}

function text(node: React.ReactNode): string {
  return React.Children.toArray(node).map(child => React.isValidElement(child)
    ? text((child as Element).props.children) : String(child)).join("");
}

function render(entryPoint?: "direct") {
  state.index = 0;
  return elements(MawasimSettlementCard({ seasonId: 1, entryPoint }));
}

function checkbox(orderNumber: string) {
  return render().find(element => element.props["aria-label"] === `تحديد أمر الإغلاق ${orderNumber}`)!;
}

function button(label: string) {
  return render().find(element => element.props.onClick && text(element).trim().startsWith(label))!;
}

beforeEach(() => {
  state.values = [];
  state.navigate.mockClear();
  vi.stubGlobal("React", React);
  const storage = new Map<string, string>();
  vi.stubGlobal("window", { sessionStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
});

it.each([
  { first: "WO-10", second: "WO-DEMO-11", firstEntry: { requestId: 10, workOrderId: "live" }, nextEntry: { requestId: 11, workOrderId: "demo" } },
  { first: "WO-DEMO-11", second: "WO-10", firstEntry: { requestId: 11, workOrderId: "demo" }, nextEntry: { requestId: 10, workOrderId: "live" } },
])("opens one order draft for the entire selection ($first)", ({ first, second, firstEntry, nextEntry }) => {
  button("غسيل الفرش").props.onClick();
  checkbox(first).props.onCheckedChange(true);
  expect(checkbox(second).props.disabled).toBe(false);
  checkbox(second).props.onCheckedChange(true);
  expect(checkbox("WO-10").props.checked).toBe(true);
  expect(checkbox("WO-DEMO-11").props.checked).toBe(true);
  expect(checkbox("WO-12").props.disabled).toBe(true);
  expect(render().some(element => text(element) === "المحدد ٢ · إجمالي المحدد ٧٣٠٫٧٥ ريال")).toBe(true);
  expect(render().some(element => text(element).includes("الدفعة التالية"))).toBe(false);

  const creationActions = render().filter(element => element.props.onClick && text(element).trim().startsWith("إنشاء أمر صرف"));
  expect(creationActions.map(element => text(element).trim())).toEqual(["إنشاء أمر صرف"]);
  expect(creationActions[0].props.disabled).toBe(false);
  creationActions[0].props.onClick();
  expect(state.navigate).toHaveBeenCalledWith("/disbursement-orders/new-direct?source=mawasim-settlement&seasonId=1");
  const draft = readSettlementSelection(7, 1)!;
  expect(draft).toEqual({ seasonId: 1, services: ["carpet"], entries: [firstEntry, nextEntry] });

  state.values = [];
  expect(checkbox("WO-10").props.checked).toBe(true);
  expect(checkbox("WO-DEMO-11").props.checked).toBe(true);
  completeSettlementSelection(7, draft);
  expect(readSettlementSelection(7, 1)).toBeUndefined();
});

it("opens the same draft from the direct-order flow and keeps its selection", () => {
  checkbox("WO-10").props.onCheckedChange(true);
  const draftUrl = "/disbursement-orders/new-direct?source=mawasim-settlement&seasonId=1&from=direct";
  const createOrder = render("direct").find(element => text(element).trim() === "التالي · تعبئة البيانات" && element.props.onClick)!;
  createOrder.props.onClick();

  expect(state.navigate).toHaveBeenCalledWith(draftUrl);
  expect(readSettlementSelection(7, 1)?.entries).toEqual([{ requestId: 10, workOrderId: "live" }]);
});
