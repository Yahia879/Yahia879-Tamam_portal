import { TRPCError } from "@trpc/server";
import type { TrpcContext } from "../../_core/context";
import { createPasswordHash, verifyPassword } from "./auth.password";
import { limitAuthAttempts } from "./auth.rate-limit";
import {
  databaseErrorHasCode,
  findLoginUsers,
  insertRequester,
  isAccountRoleEnabled,
  recordLogin,
  requireAuthDb,
} from "./auth.repository";
import {
  accountCanSignIn,
  getLocalSessionKey,
  setLocalSessionCookie,
  signLocalSession,
} from "./auth.session";
import {
  readProof,
  type LoginInput,
  type RegisterRequesterInput,
} from "./auth.validation";
import { saveRegistrationProof } from "./auth.proof-storage";

const suspendedMessage =
  "ROLE_SUSPENDED: عذراً، لا يمكن تسجيل الدخول. هذا الدور موقوف حالياً، يرجى مراجعة الإدارة";

export async function withAuthErrors<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "تعذر إتمام العملية حالياً، يرجى المحاولة مرة أخرى",
    });
  }
}

export async function login(input: LoginInput, ctx: TrpcContext) {
  const identifier = input.portal === "staff" ? input.email : input.phone;
  const clearAccountAttempts = limitAuthAttempts(
    "login",
    ctx.req.ip,
    identifier,
    60,
    8
  );
  const db = await requireAuthDb();
  const candidates = await findLoginUsers(db, input);
  let user: (typeof candidates)[number] | undefined;
  if (candidates.length === 0) await verifyPassword(input.password, null);
  for (const candidate of candidates) {
    if (await verifyPassword(input.password, candidate.passwordHash)) {
      user = candidate;
      break;
    }
  }
  if (!user) {
    const label = input.portal === "staff" ? "البريد الإلكتروني" : "رقم الجوال";
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: `${label} أو كلمة المرور غير صحيحة`,
    });
  }
  clearAccountAttempts();

  if (!accountCanSignIn(user)) {
    const messages = {
      pending: "حسابك قيد المراجعة. يرجى انتظار الاعتماد.",
      suspended: suspendedMessage,
      blocked: "حسابك محظور.",
      active: "لا يمكن تسجيل الدخول إلى هذا الحساب",
    };
    throw new TRPCError({ code: "FORBIDDEN", message: messages[user.status] });
  }
  if (!(await isAccountRoleEnabled(db, user.id, user.role))) {
    throw new TRPCError({ code: "FORBIDDEN", message: suspendedMessage });
  }
  const key = getLocalSessionKey();
  if (!key)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "خدمة تسجيل الدخول غير متاحة حالياً",
    });
  const token = await signLocalSession(user, key);
  await recordLogin(db, user.id, ctx.req.ip);
  setLocalSessionCookie(ctx, token);
  return {
    success: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
    },
  };
}

export async function registerRequester(
  input: RegisterRequesterInput,
  ip: string | undefined
) {
  limitAuthAttempts("requester-registration", ip, input.email, 20, 5);
  const proof = readProof(input.proof);
  if (!proof)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "يرجى إرفاق ملف PDF أو صورة JPG أو PNG أو WebP صالحة",
    });
  const db = await requireAuthDb();
  const { proof: _proof, password, ...details } = input;
  const passwordHash = await createPasswordHash(password);
  const document = await saveRegistrationProof(proof);
  let inserted = false;
  try {
    const record = {
      ...details,
      passwordHash,
      proofDocument: document.url,
      role: "service_requester",
      status: "pending",
      loginMethod: "local",
    } as const;
    try {
      inserted = await insertRequester(db, record);
    } catch (error) {
      if (!databaseErrorHasCode(error, "ER_LOCK_DEADLOCK")) throw error;
      inserted = await insertRequester(db, record);
    }
  } catch (error) {
    if (!databaseErrorHasCode(error, "ER_DUP_ENTRY")) throw error;
  } finally {
    if (!inserted) await document.remove();
  }
  if (!inserted) {
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "تعذر إنشاء الحساب بالبيانات المدخلة. راجع بياناتك أو تواصل مع الجمعية.",
    });
  }
  return {
    success: true,
    message: "تم التسجيل بنجاح. يرجى انتظار اعتماد حسابك.",
  };
}
