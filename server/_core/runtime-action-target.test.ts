import { expect, it, vi } from "vitest";
import { describeRuntimeFailure } from "../../shared/runtime-log-context";
import { runtimeActionTarget, verifiedLoginActor } from "./runtime-action-target";

it("extracts only the approved entity field and uses the verified result for creations", async () => {
  const raw = vi.fn().mockResolvedValue({ id: 31, name: "new value", password: "must stay private" });
  await expect(runtimeActionTarget("categories.updateCategory", { success: true }, raw))
    .resolves.toEqual({ entityType: "category", entityId: "31" });
  await expect(runtimeActionTarget("categories.createCategory", { id: 40 }, raw))
    .resolves.toEqual({ entityType: "category", entityId: "40" });
  await expect(runtimeActionTarget("disbursements.createDirectOrder", { id: 90 }))
    .resolves.toEqual({ entityType: "disbursement-order", entityId: "90" });
  await expect(runtimeActionTarget("categories.updateCategory", {}, async () => ({ id: "private-email@example.test" })))
    .resolves.toEqual({ entityType: "category", entityId: undefined });
  await expect(runtimeActionTarget("unknown.operation", { id: 40 }, raw)).resolves.toBeUndefined();
  expect(raw).toHaveBeenCalledTimes(1);
});

it("records the verified scope of Mawasim workflow and report actions", async () => {
  const scopedRequest = async () => ({ requestId: 34, seasonId: 6, specialRequest: "private" });
  for (const operation of ["schedule", "review", "deleteRequest", "workOrder"]) {
    await expect(runtimeActionTarget("mawasim." + operation, {}, scopedRequest))
      .resolves.toEqual({ entityType: "season-request", entityId: "34" });
  }
  await expect(runtimeActionTarget("mawasim.exportRequests", {}, scopedRequest))
    .resolves.toEqual({ entityType: "season", entityId: "6" });
  await expect(runtimeActionTarget("mawasim.reviewException", {}, async () => ({ id: 10 })))
    .resolves.toEqual({ entityType: "season-exception", entityId: "10" });
  await expect(runtimeActionTarget("mawasim.revokeGrant", {}, async () => ({ grantId: 22 })))
    .resolves.toEqual({ entityType: "season-grant", entityId: "22" });
});

it("uses a verified successful login account and avoids inventing an actor based on input", async () => {
  const actor = verifiedLoginActor("auth.login", { user: { id: 4, role: "super_admin", email: "private@example.test" } });
  expect(actor).toEqual({ id: 4, role: "super_admin" });
  expect(verifiedLoginActor("auth.login", { email: "private@example.test" })).toBeUndefined();
  await expect(runtimeActionTarget("auth.login", undefined, undefined, actor?.id))
    .resolves.toEqual({ entityType: "account", entityId: "4" });
});

it("classifies the service and stage from the operation and captured error code", () => {
  expect(describeRuntimeFailure({ operation: "onedrive.download", code: "ONEDRIVE_DOWNLOAD_FAILED" }, "backend"))
    .toEqual({ service: "OneDrive", stage: "download" });
  expect(describeRuntimeFailure({ operation: "categories.createCategory", diagnostic: { systemCode: "ER_DATA_TOO_LONG" } }, "backend"))
    .toEqual({ service: "categories", stage: "database" });
  expect(describeRuntimeFailure({ operation: "auth.login", code: "RPC_TIMEOUT" }, "mobile"))
    .toEqual({ service: "auth", stage: "timeout" });
  expect(describeRuntimeFailure({ operation: "react.render" }, "web"))
    .toEqual({ service: "web-app", stage: "render" });
});
