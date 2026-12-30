export type RuntimeFrame = { file: string; line: number; column?: number; functionName?: string };

export type RuntimeEnvironment = {
  deviceType?: string;
  deviceModel?: string;
  manufacturer?: string;
  os?: string;
  osVersion?: string;
  browser?: string;
  browserVersion?: string;
  runtime?: string;
  runtimeVersion?: string;
  appVersion?: string;
  architecture?: string;
  cpuCores?: number;
  memoryGB?: number;
};

export type RuntimeDiagnostics = {
  environment?: RuntimeEnvironment;
  clientEnvironment?: RuntimeEnvironment;
  stack?: RuntimeFrame[];
  errorType?: string;
  systemCode?: string;
};

const maxFrames = 32;
const maxFrameCandidates = 96;
const maxStackCharacters = 64 * 1024;

export function installRuntimeStackLimit() {
  const runtimeError = Error as ErrorConstructor & { stackTraceLimit?: number };
  try {
    if (typeof runtimeError.stackTraceLimit === "number" && runtimeError.stackTraceLimit < maxFrames) {
      runtimeError.stackTraceLimit = maxFrames;
    }
  } catch {
    // Some engines manage their stack limit themselves.
  }
}
const labelPattern = /^[A-Za-z0-9][A-Za-z0-9 ,._()+-]{0,63}$/;
const functionPattern = /^[A-Za-z_$<][A-Za-z0-9_$.[\]<> -]{0,63}$/;
const sourcePattern = /^[A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_@.-]+)*\.(?:[cm]?[jt]sx?|bundle)$/i;

function asRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" ? input as Record<string, unknown> : {};
}

function label(value: unknown) {
  if (typeof value !== "string") return undefined;
  const cleaned = value.trim();
  return labelPattern.test(cleaned) ? cleaned : undefined;
}

function position(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2_147_483_647 ? value : undefined;
}

function boundedNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 256 ? value : undefined;
}

const environmentKeys = [
  "deviceType", "deviceModel", "manufacturer", "os", "osVersion", "browser", "browserVersion", "runtime",
  "runtimeVersion", "appVersion", "architecture",
] as const;

export function cleanRuntimeEnvironment(input: unknown): RuntimeEnvironment | undefined {
  const raw = asRecord(input);
  const environment: RuntimeEnvironment = {};
  for (const key of environmentKeys) {
    const value = label(raw[key]);
    if (value !== undefined) environment[key] = value;
  }
  const cpuCores = boundedNumber(raw.cpuCores);
  const memoryGB = boundedNumber(raw.memoryGB);
  if (cpuCores !== undefined && Number.isInteger(cpuCores)) environment.cpuCores = cpuCores;
  if (memoryGB !== undefined) environment.memoryGB = memoryGB;
  return Object.keys(environment).length ? environment : undefined;
}

function sourceFile(input: unknown) {
  if (typeof input !== "string" || input.length > 2048) return undefined;
  // Retain source roots or an artifact name, never an absolute path, host, query or fragment.
  const path = input.replace(/\\/g, "/").split(/[?#]/, 1)[0].replace(/^[a-z][\w+.-]*:\/\/[^/]*/i, "");
  if (/^node:[A-Za-z0-9_/.-]{1,90}$/.test(path) && !path.includes("..")) return path;
  const root = path.match(/(?:^|\/)(client\/src\/|node_modules\/|server\/|src\/|shared\/|dist\/|assets\/)/g)?.pop();
  const relative = root ? path.slice(path.lastIndexOf(root) + (root.startsWith("/") ? 1 : 0)) : path.split("/").pop();
  if (!relative || relative.length > 110 || relative.split("/").some(part => part === "." || part === "..")) return undefined;
  return sourcePattern.test(relative) ? relative : undefined;
}

export function runtimeFrame(file: unknown, line: unknown, column?: unknown, functionName?: unknown): RuntimeFrame | undefined {
  const path = sourceFile(file);
  const row = position(line);
  if (!path || row === undefined) return undefined;
  const col = position(column);
  const name = typeof functionName === "string" && functionPattern.test(functionName) ? functionName : undefined;
  return { file: path, line: row, ...(col !== undefined ? { column: col } : {}), ...(name ? { functionName: name } : {}) };
}

export function cleanRuntimeDiagnostics(input: unknown): RuntimeDiagnostics | undefined {
  const raw = asRecord(input);
  const stack: RuntimeFrame[] = [];
  if (Array.isArray(raw.stack)) {
    for (const value of raw.stack.slice(0, maxFrameCandidates)) {
      const frame = asRecord(value);
      const cleaned = runtimeFrame(frame.file, frame.line, frame.column, frame.functionName);
      if (cleaned) stack.push(cleaned);
      if (stack.length === maxFrames) break;
    }
  }
  const diagnostics = {
    environment: cleanRuntimeEnvironment(raw.environment),
    clientEnvironment: cleanRuntimeEnvironment(raw.clientEnvironment),
    stack: stack.length ? stack : undefined,
    errorType: typeof raw.errorType === "string" && /^[A-Za-z]{1,24}Error$|^Error$|^DOMException$/.test(raw.errorType)
      ? raw.errorType : undefined,
    systemCode: typeof raw.systemCode === "string" && /^(?:ER_|ERR_|E(?:AI_|CONN|HOST|NET|NOTFOUND|NOTDIR|ISDIR|TIMED|PIPE|ACCES|NOENT|INVAL))[A-Z_0-9]{0,45}$/.test(raw.systemCode)
      ? raw.systemCode : undefined,
  };
  return Object.values(diagnostics).some(value => value !== undefined) ? diagnostics : undefined;
}

function stackFrames(stack: unknown): RuntimeFrame[] {
  if (typeof stack !== "string") return [];
  const frames: RuntimeFrame[] = [];
  for (const raw of stack.slice(0, maxStackCharacters).split("\n", maxFrameCandidates)) {
    if (raw.length > 2300) continue;
    const line = raw.trim();
    let name: string | undefined;
    let frame: string;
    if (line.startsWith("at ")) {
      const text = line.slice(3);
      const parenthesis = text.lastIndexOf(" (");
      name = parenthesis >= 0 ? text.slice(0, parenthesis) : undefined;
      frame = (parenthesis >= 0 ? text.slice(parenthesis + 2) : text).replace(/\)$/, "").replace(/^address at /, "");
    } else {
      const separator = line.indexOf("@");
      if (separator < 0 || !/^(?:[A-Za-z_$][\w.$<>]*)?@/.test(line)) continue;
      name = line.slice(0, separator);
      frame = line.slice(separator + 1);
    }
    const location = /^(.*):(\d+):(\d+)$/.exec(frame);
    if (!location) continue;
    const parsed = runtimeFrame(location[1], Number(location[2]), Number(location[3]), name);
    if (parsed) frames.push(parsed);
    if (frames.length === maxFrames) break;
  }
  return frames;
}

export function captureRuntimeDiagnostics(
  error?: unknown, environment?: RuntimeEnvironment, fallback?: RuntimeFrame, clientEnvironment?: RuntimeEnvironment,
): RuntimeDiagnostics | undefined {
  let inspected: Error | undefined;
  let stack: RuntimeFrame[] = [];
  let systemCode: unknown;
  let errorType: unknown;
  try {
    if (error instanceof Error) {
      inspected = error;
      for (let depth = 0; depth < 3 && inspected.cause instanceof Error && inspected.cause !== inspected; depth++) {
        inspected = inspected.cause;
      }
      stack = stackFrames(inspected.stack);
      if (!stack.length && inspected !== error) stack = stackFrames(error.stack);
      errorType = inspected.name;
      systemCode = (inspected as Error & { code?: string }).code;
    }
  } catch {
    // Exception diagnostics must never interfere with error handling.
  }
  return cleanRuntimeDiagnostics({ environment, clientEnvironment, stack: stack.length ? stack : fallback ? [fallback] : [], errorType, systemCode });
}

export function browserRuntimeEnvironment(userAgent: string, platform?: string): RuntimeEnvironment | undefined {
  const ua = userAgent.slice(0, 512);
  const android = /Android[ /]([\d.]+)/i.exec(ua);
  const ios = /(?:iPhone OS|CPU OS|CPU iPhone OS) ([\d_]+)/i.exec(ua);
  const windows = /Windows NT ([\d.]+)/i.exec(ua);
  const mac = /Mac OS X ([\d_.]+)/i.exec(ua);
  const chromeOs = /CrOS [^ )]+ ([\d.]+)/i.exec(ua);
  const model = /Android[^;)]*;\s*([^;)]+?)\s+Build\//i.exec(ua)?.[1];
  const products = [
    ["Edge", /(?:EdgA|EdgiOS|Edg)\/([\d.]+)/i],
    ["Samsung Internet", /SamsungBrowser\/([\d.]+)/i],
    ["Opera", /(?:OPR|OPiOS)\/([\d.]+)/i],
    ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/i],
    ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/i],
    ["Safari", /Version\/([\d.]+).*Safari\//i],
  ] as const;
  let browser: string | undefined;
  let browserVersion: string | undefined;
  for (const [product, pattern] of products) {
    const match = pattern.exec(ua);
    if (match) { browser = product; browserVersion = match[1]; break; }
  }
  const os = android ? "Android" : ios ? (/iPad/i.test(ua) ? "iPadOS" : "iOS") : windows ? "Windows"
    : chromeOs ? "ChromeOS" : mac ? "macOS" : /Linux/i.test(ua) ? "Linux" : platform;
  const osVersion = (android?.[1] ?? ios?.[1] ?? windows?.[1] ?? chromeOs?.[1] ?? mac?.[1])?.replace(/_/g, ".");
  const deviceType = /iPad|tablet/i.test(ua) || (android && !/Mobile/i.test(ua)) ? "Tablet"
    : /Mobile|iPhone|iPod/i.test(ua) ? "Phone" : os ? "Desktop or laptop" : undefined;
  return cleanRuntimeEnvironment({ deviceType, deviceModel: model?.trim() === "K" ? undefined : model, os, osVersion, browser, browserVersion });
}
