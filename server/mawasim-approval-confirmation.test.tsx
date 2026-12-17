import React from "react";
import { expect, it, vi } from "vitest";
import { defaultSeasonalSettings } from "../shared/mawasim";

const state = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0, approve: vi.fn(), onSuccess: null as ((data: unknown, input: unknown) => void) | null }));
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = state.cursor++;
    if (!(index in state.values)) state.values[index] = typeof initial === "function" ? initial() : initial;
    return [state.values[index], (value: unknown) => { state.values[index] = value; }];
  },
  useRef: () => ({ current: null }),
  useMemo: (factory: () => unknown) => factory(),
}));
vi.mock("@/lib/trpc", () => ({ trpc: { mawasim: {
  photos: { useQuery: () => ({}) },
  review: { useMutation: (options: { onSuccess: typeof state.onSuccess }) => {
    state.onSuccess = options.onSuccess;
    return { mutate: state.approve, isPending: false };
  } },
  revokeApproval: { useMutation: () => ({ isPending: false }) },
  deleteRequest: { useMutation: () => ({ isPending: false }) },
} } }));

function elements(node: React.ReactNode): React.ReactElement<any>[] {
  return React.Children.toArray(node).flatMap(child => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return [];
    return [child, ...elements(child.props.children)];
  });
}

function text(node: React.ReactNode): string {
  return React.Children.toArray(node).map(child => React.isValidElement<{ children?: React.ReactNode }>(child)
    ? text(child.props.children) : String(child)).join("");
}

it("waits for confirmation before approving and shows a receipt only after success", async () => {
  vi.stubGlobal("React", React);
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
  state.onSuccess?.(undefined, state.approve.mock.calls[0][0]);
  expect(onApproved).toHaveBeenCalledOnce();
  expect(refresh).toHaveBeenCalledOnce();
  expect(elements(render()).some(element => element.props.open === true)).toBe(false);
  const receipt = MawasimApprovalReceipt({ receipt: { id: 93, mosqueName: request.mosqueName }, onClose: vi.fn() });
  expect(receipt.props.open).toBe(true);
  expect(text(receipt)).toContain("تم الاعتماد بنجاح");
  expect(text(receipt)).toContain("#93");
});
