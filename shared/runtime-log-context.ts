import type { LogDetails, LogSource } from "./runtime-log";

export type RuntimeActionTarget = { entityType: string; entityId?: string };
export type RuntimeFailureContext = { service: string; stage: string };

export function describeRuntimeFailure(
  { operation, code, status, diagnostic }: Pick<LogDetails, "operation" | "code" | "status" | "diagnostic">,
  source: LogSource,
): RuntimeFailureContext {
  const part = operation.split(".", 1)[0];
  if (operation.startsWith("onedrive.")) {
    const action = operation.split(".")[1];
    return { service: "OneDrive", stage: ["upload", "download", "delete"].includes(action) ? action : "execution" };
  }
  if (operation.startsWith("notification.")) {
    return { service: "notifications", stage: status ? "provider-response" : "delivery" };
  }
  if (operation.startsWith("projectSurplus.")) return { service: "project-surplus", stage: "background-job" };
  if (operation === "server.start") return { service: "server", stage: "startup" };
  if (operation === "uncaughtException" || operation === "unhandledRejection") return { service: "server", stage: "runtime" };
  if (operation === "react.render") return { service: source === "mobile" ? "mobile-app" : "web-app", stage: "render" };
  if (["window.error", "unhandledrejection", "native.error"].includes(operation)) {
    return { service: source === "mobile" ? "mobile-app" : "web-app", stage: "runtime" };
  }
  if (operation === "fonts.load") return { service: "mobile-app", stage: "startup" };
  if (operation === "session.restore") return { service: "auth", stage: "session" };
  if (operation.includes("/reports/") || operation.endsWith("/pdf") || part === "reports" || code?.startsWith("REPORT_") || code === "REQUEST_PDF_FAILED") {
    return { service: "reports", stage: code === "REPORT_DATABASE_UNAVAILABLE" ? "database" : "generation" };
  }

  const service = operation === "upload" || operation.includes("/api/upload") ? "uploads"
    : /^[A-Za-z][A-Za-z0-9]{0,45}$/.test(part) ? part : "api";
  if (code?.endsWith("_TIMEOUT")) return { service, stage: "timeout" };
  if (code?.endsWith("_TRANSPORT_ERROR")) return { service, stage: "connection" };
  if (code?.endsWith("_INVALID_RESPONSE") || code?.endsWith("_SERVER_ERROR") && source !== "backend") {
    return { service, stage: "response" };
  }
  if (status === 401 || code === "UNAUTHORIZED") return { service, stage: "authentication" };
  if (status === 403 || code === "FORBIDDEN") return { service, stage: "authorization" };
  if (status === 400 || code === "BAD_REQUEST") return { service, stage: "validation" };
  if (diagnostic?.systemCode?.startsWith("ER_")) return { service, stage: "database" };
  return { service, stage: "execution" };
}
