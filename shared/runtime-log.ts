import { describeRuntimeFailure, type RuntimeActionTarget, type RuntimeFailureContext } from "./runtime-log-context";
import type { RuntimeDiagnostics } from "./runtime-diagnostics";

export type LogDetails = {
  operation: string;
  status?: number;
  durationMs?: number;
  code?: string;
  userId?: number;
  userRole?: string;
  eventKey?: string;
  requestId?: string;
  line?: number;
  column?: number;
  fatal?: boolean;
  diagnostic?: RuntimeDiagnostics;
  target?: RuntimeActionTarget;
  failureContext?: RuntimeFailureContext;
};

export const runtimeLogViewerRoles = ["super_admin", "system_admin"];

export function canViewRuntimeLogs(role?: string) {
  return !!role && runtimeLogViewerRoles.includes(role);
}

export const runtimeRequestIdHeader = "x-request-id";
export const runtimeRequestIdPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export type LogKind = "action" | "exception";
export type LogSource = "backend" | "web" | "mobile";
export type RuntimeLogEntry = LogDetails & {
  actorName?: string;
  kind: LogKind;
  source: LogSource;
  timestamp: number;
};

export function runtimeErrorCode(error: unknown): string {
  if (error instanceof TypeError) return "TypeError";
  if (error instanceof ReferenceError) return "ReferenceError";
  if (error instanceof RangeError) return "RangeError";
  if (error instanceof SyntaxError) return "SyntaxError";
  return error instanceof Error ? "Error" : "UnknownError";
}

export function createRuntimeLogEntry(
  source: LogSource,
  kind: LogKind,
  { operation, status, durationMs, code, userId, userRole, eventKey, requestId, line, column, fatal, diagnostic, target, failureContext }: LogDetails,
): RuntimeLogEntry {
  return {
    source, kind, timestamp: Date.now(), operation, status,
    durationMs: durationMs === undefined ? undefined : Math.round(durationMs * 100) / 100,
    code, userId, userRole, eventKey, requestId, fatal,
    line: line ?? diagnostic?.stack?.[0]?.line,
    column: column ?? diagnostic?.stack?.[0]?.column,
    diagnostic: kind === "exception" ? diagnostic : undefined,
    target: kind === "action" ? target : undefined,
    failureContext: kind === "exception"
      ? failureContext ?? describeRuntimeFailure({ operation, code, status, diagnostic }, source)
      : undefined,
  };
}
