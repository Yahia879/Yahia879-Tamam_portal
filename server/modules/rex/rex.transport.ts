import { setTimeout as delay } from "node:timers/promises";
import { TRPCError } from "@trpc/server";

export type ProviderOperation = "transcription" | "speech" | "model";
type FailureReason = "configuration" | "credentials" | "quota" | "rate" | "timeout" | "network" | "access" | "upstream" | "request" | "response";

class ProviderFailure extends Error {
  constructor(readonly reason: FailureReason, readonly status?: number, readonly retryAfter?: number, readonly networkCode?: string) {
    super(status ? `Gemini HTTP ${status}` : `Gemini ${reason}`);
  }
}

const operations = {
  transcription: { label: "تفريغ التسجيل الصوتي", alternative: "يمكنك إرسال رسالتك كتابةً.", attemptMs: 16_000 },
  speech: { label: "تشغيل صوت الوكيل سِراج", alternative: "يمكنك قراءة الرد ومتابعة المحادثة كتابةً.", attemptMs: 34_000 },
  model: { label: "فهم الرسالة عبر النموذج الذكي", alternative: "يمكنك استخدام خيارات المحادثة أو إعادة صياغة رسالتك.", attemptMs: 6_000 },
};

function publicFailure(operation: ProviderOperation, failure: ProviderFailure) {
  const { label, alternative } = operations[operation];
  const heading = `تعذّر ${label}.`;
  const messages: Record<FailureReason, string> = {
    configuration: `${heading} الخدمة غير مفعّلة حاليًا.`,
    credentials: `${heading} تعذّرت مصادقة الخدمة لدى مزوّدها.`,
    quota: `${heading} بلغ مزوّد الخدمة حدّ الاستخدام لهذا النموذج.`,
    rate: `${heading} بلغ مزوّد الخدمة حدّ الطلبات. حاول بعد قليل.`,
    timeout: `${heading} انتهت مهلة الاتصال. حاول مجددًا.`,
    network: `${heading} انقطع الاتصال بمزوّد الخدمة. حاول مجددًا.`,
    access: `${heading} يتعذّر على الخادم الوصول إلى مزوّد الخدمة.`,
    upstream: `${heading} مزوّد الخدمة غير متاح مؤقتًا. حاول مجددًا.`,
    request: `${heading} لم يقبل مزوّد الخدمة الطلب.`,
    response: `${heading} لم يُرجع مزوّد الخدمة نتيجة صالحة. حاول مجددًا.`,
  };
  const code = failure.reason === "configuration" ? "PRECONDITION_FAILED"
    : failure.reason === "quota" || failure.reason === "rate" ? "TOO_MANY_REQUESTS" : "SERVICE_UNAVAILABLE";
  return new TRPCError({ code, message: `${messages[failure.reason]} ${alternative}`, cause: failure });
}

type ErrorDetails = {
  error?: {
    details?: { "@type"?: string; reason?: string; retryDelay?: string; violations?: { quotaId?: string; quotaValue?: string | number; quotaMetric?: string }[] }[];
  };
};

const detailType = (detail: { "@type"?: string } | undefined, name: string) =>
  typeof detail?.["@type"] === "string" && detail["@type"].endsWith(`google.rpc.${name}`);

function retryHeader(value: string | null) {
  if (!value) return;
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value) * 1000;
  const time = Date.parse(value);
  return Number.isFinite(time) ? Math.max(0, time - Date.now()) : undefined;
}

async function httpFailure(response: Response) {
  const { status } = response;
  const retryAfter = retryHeader(response.headers.get("retry-after"));
  if (status >= 500 || status === 408) {
    await response.body?.cancel().catch(() => {});
    return new ProviderFailure(status === 408 || status === 504 ? "timeout"
      : [500, 502, 503].includes(status) ? "upstream" : "request", status, retryAfter);
  }
  const payload = await response.json().catch(() => undefined) as ErrorDetails | undefined;
  const details = Array.isArray(payload?.error?.details) ? payload.error.details : [];
  if (status === 429) {
    const violations = details.filter(detail => detailType(detail, "QuotaFailure"))
      .flatMap(detail => Array.isArray(detail.violations) ? detail.violations : []);
    if (violations.some(violation => violation && (String(violation.quotaValue) === "0"
      || /per.?day|daily|per.?month|monthly|spend/i.test(`${violation.quotaId ?? ""} ${violation.quotaMetric ?? ""}`)))) {
      return new ProviderFailure("quota", status);
    }
    const retryInfo = details.find(detail => detailType(detail, "RetryInfo"));
    const seconds = typeof retryInfo?.retryDelay === "string" ? /^(\d+(?:\.\d+)?)s$/.exec(retryInfo.retryDelay)?.[1] : undefined;
    return new ProviderFailure("rate", status, Math.max(retryAfter ?? 0, Number(seconds ?? 0) * 1000));
  }
  if (status === 401 || status === 403 || details.some(detail =>
    detailType(detail, "ErrorInfo") && typeof detail.reason === "string"
    && (detail.reason.startsWith("API_KEY_") || detail.reason === "SERVICE_DISABLED"))) {
    return new ProviderFailure("credentials", status);
  }
  return new ProviderFailure("request", status);
}

function transportFailure(error: unknown) {
  if (error instanceof ProviderFailure) return error;
  const problem = error as { name?: string; cause?: { code?: string }; code?: string } | undefined;
  const code = problem?.cause?.code ?? problem?.code;
  const safeCode = typeof code === "string" && /^[A-Z][A-Z_0-9]+$/.test(code) ? code : undefined;
  if (problem?.name === "TimeoutError" || safeCode?.includes("TIMEOUT") || safeCode === "ETIMEDOUT") {
    return new ProviderFailure("timeout", undefined, undefined, safeCode);
  }
  if (["EACCES", "EPERM", "ENOTFOUND"].includes(safeCode ?? "") || /CERT|TLS|VERIFY_LEAF/.test(safeCode ?? "")) {
    return new ProviderFailure("access", undefined, undefined, safeCode);
  }
  return new ProviderFailure("network", undefined, undefined, safeCode);
}

export function invalidProviderResponse(operation: ProviderOperation, model: string) {
  console.warn("[rex] Gemini invalid response", { operation, model });
  return publicFailure(operation, new ProviderFailure("response"));
}

export function canUseSpeechCompatibilityApi(error: unknown) {
  return error instanceof TRPCError && error.cause instanceof ProviderFailure && error.cause.reason === "request"
    && [400, 404, 405, 501].includes(error.cause.status ?? 0);
}

export async function providerRequest(operation: ProviderOperation, model: string, path: string, body: object, deadline: number) {
  const key = process.env.REX_GEMINI_API_KEY?.trim();
  if (!key) throw publicFailure(operation, new ProviderFailure("configuration"));
  const serialized = JSON.stringify(body);
  for (let attempt = 1; ; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw publicFailure(operation, new ProviderFailure("timeout"));
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: serialized,
        redirect: "error",
        signal: AbortSignal.timeout(Math.min(operations[operation].attemptMs, remaining)),
      });
      if (!response.ok) throw await httpFailure(response);
      try {
        return await response.json() as unknown;
      } catch (error) {
        if (error instanceof SyntaxError) throw new ProviderFailure("response");
        throw error;
      }
    } catch (error) {
      const failure = transportFailure(error);
      const backoff = 300 * 2 ** (attempt - 1) + Math.floor(Math.random() * 150);
      const waitMs = Math.max(backoff, failure.retryAfter ?? 0);
      const retry = ["rate", "timeout", "network", "upstream", "response"].includes(failure.reason)
        && attempt < (operation === "model" ? 2 : 3) && waitMs + (operation === "speech" ? 5000 : 1500) < deadline - Date.now();
      console.warn("[rex] Gemini request failed", {
        operation, model, api: path === "interactions" ? "interactions" : "generateContent", attempt,
        reason: failure.reason, status: failure.status, networkCode: failure.networkCode,
        retryAfterMs: failure.retryAfter, retryInMs: retry ? waitMs : undefined,
      });
      if (!retry) throw publicFailure(operation, failure);
      await delay(waitMs);
    }
  }
}
