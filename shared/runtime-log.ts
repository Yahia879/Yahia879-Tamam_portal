export type LogDetails = {
  operation: string;
  status?: number;
  durationMs?: number;
  code?: string;
  userId?: number;
  line?: number;
  column?: number;
};

export type LogKind = "action" | "exception";
export type LogSource = "backend" | "web" | "mobile";
export type RuntimeLogEntry = LogDetails & {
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
  { operation, status, durationMs, code, userId, line, column }: LogDetails,
): RuntimeLogEntry {
  return {
    source, kind, timestamp: Date.now(), operation, status,
    durationMs: durationMs === undefined ? undefined : Math.round(durationMs * 100) / 100,
    code, userId, line, column,
  };
}
