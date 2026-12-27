import { z } from "zod";
import { router, publicProcedure, protectedProcedure } from "../_core/trpc";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import { users, employees, auditLogs, userRoleAssignments, roles, rolePermissions, signatories } from "../../drizzle/schema";
import { calculateUserPermissions, checkPermission } from "../permissions";
import { eq, and, isNull, inArray, sql, or, ne, asc } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { COOKIE_NAME } from "../../shared/const";
import { getSessionCookieOptions } from "../_core/cookies";
import { createPasswordHash, verifyPassword } from "../modules/auth/auth.password";
import { accountEmail, loginSchema, newPassword, registerRequesterSchema, resetCode } from "../modules/auth/auth.validation";
import { login, registerRequester, withAuthErrors } from "../modules/auth/auth.service";
import { requestPasswordReset, resetPasswordWithCode, verifyResetCode } from "../modules/auth/auth.password-reset";
import { getLocalSessionKey, setLocalSessionCookie, signLocalSession } from "../modules/auth/auth.session";

function generateRequestNumber(): string {
  const timestamp = Date.now().toString(36);
  const random = randomBytes(4).toString("hex");
  return `REQ-${timestamp}-${random}`.toUpperCase();
}

const createEmployeeSchema = z.object({
  email: z.string().email("البريد الإلكتروني غير صالح"),
  password: newPassword,
  name: z.string().min(2, "الاسم يجب أن يكون حرفين على الأقل").max(60, "الاسم يجب ألا يتجاوز 60 حرف"),
  phone: z.string().optional(),
  nationalId: z.string().optional(),
  role: z.enum([
    "super_admin",
    "system_admin",
    "projects_office",
    "field_team",
    "quick_response",
    "financial",
    "project_manager",
    "corporate_comm",
  ]),
  employeeNumber: z.string().optional(),
  department: z.string().optional(),
  position: z.string().optional(),
});

export const authRouter = router({
  register: publicProcedure.input(registerRequesterSchema)
    .mutation(({ input, ctx }) => withAuthErrors(() => registerRequester(input, ctx.req.ip))),

  login: publicProcedure.input(loginSchema)
    .mutation(({ input, ctx }) => withAuthErrors(() => login(input, ctx))),

  logout: protectedProcedure.mutation(async ({ ctx }) => {
    const cookieOptions = getSessionCookieOptions(ctx.req);
    ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });

    if (ctx.user) {
      const db = await getDb();
      if (db) {
        await db.insert(auditLogs).values({
          userId: ctx.user.id,
          action: "user_logout",
          entityType: "user",
          entityId: ctx.user.id,
        });
      }
    }

    return { success: true };
  }),

  // الحصول على بيانات المستخدم الحالي (مع حقن الدور المخصص والصلاحيات)
  me: publicProcedure.query(async ({ ctx }) => {
    if (!ctx.user) return null;

    const db = await getDb();
    const { passwordHash: _passwordHash, ...sessionUser } = ctx.user;
    if (!db) return { ...sessionUser, permissions: [] };

    // التحقق من حالة الدور (Kill Switch - إبطال الجلسات النشطة للأدوار الموقوفة)
    const userRoles = await db
      .select({ 
        id: roles.id, 
        isActive: roles.isActive 
      })
      .from(roles)
      .leftJoin(userRoleAssignments, eq(roles.id, userRoleAssignments.roleId))
      .where(
        or(
          eq(roles.id, ctx.user.role || ""),
          and(
            eq(userRoleAssignments.userId, ctx.user.id),
            sql`(${userRoleAssignments.expiresAt} IS NULL OR ${userRoleAssignments.expiresAt} > NOW())`
          )
        )
      );

    if (userRoles.length > 0) {
      const hasActiveRole = userRoles.some(r => r.isActive);
      if (!hasActiveRole) {
        const cookieOptions = getSessionCookieOptions(ctx.req);
        ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
        throw new TRPCError({ 
          code: "UNAUTHORIZED", 
          message: "ROLE_SUSPENDED: عذراً، لا يمكن تسجيل الدخول. هذا الدور موقوف حالياً، يرجى مراجعة الإدارة" 
        });
      }
    }

    // هل للمستخدم دور مخصص في جدول user_roles؟
    const [customRoleAssignment] = await db
      .select({
        roleId: roles.id,
        roleNameAr: roles.nameAr,
        roleNameEn: roles.nameEn,
        isActive: roles.isActive,
        roleDescription: roles.description,
      })
      .from(userRoleAssignments)
      .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
      .where(
        and(
          eq(userRoleAssignments.userId, ctx.user.id),
          sql`(${userRoleAssignments.expiresAt} IS NULL OR ${userRoleAssignments.expiresAt} > NOW())`
        )
      )
      .limit(1);

    // حساب الصلاحيات الموسعة باستخدام الدالة المركزية
    const permissions = await calculateUserPermissions(ctx.user.id);

    // التحقق مما إذا كان المستخدم مفوض توقيع رقمي مرخص
    let linkedSignatorySignatureUrl: string | null = null;
    let linkedSignatoryName: string | null = null;
    let linkedSignatoryTitle: string | null = null;
    let isLinkedSignatory = false;

    if (ctx.user?.id || ctx.user?.email) {
      const signatoryConds = [];
      if (ctx.user.id) {
        signatoryConds.push(eq(signatories.userId, ctx.user.id));
      }
      if (ctx.user.email) {
        signatoryConds.push(
          and(
            sql`length(${signatories.email}) > 0`,
            eq(signatories.email, ctx.user.email)
          )
        );
      }
      const [signatoryRec] = await db
        .select({
          id: signatories.id,
          name: signatories.name,
          title: signatories.title,
          signatureUrl: signatories.signatureUrl,
        })
        .from(signatories)
        .where(or(...signatoryConds))
        .limit(1);

      if (signatoryRec) {
        isLinkedSignatory = true;
        if (signatoryRec.signatureUrl) {
          linkedSignatorySignatureUrl = signatoryRec.signatureUrl;
        }
        if (signatoryRec.name) {
          linkedSignatoryName = signatoryRec.name;
        }
        if (signatoryRec.title) {
          linkedSignatoryTitle = signatoryRec.title;
        }
      }
    }

    const finalSignatureUrl = (ctx.user as any).signatureUrl || linkedSignatorySignatureUrl || null;
    const finalSignatureName = (ctx.user as any).signatureName || linkedSignatoryName || ctx.user.name || "";
    const finalSignatureDepartment = (ctx.user as any).signatureDepartment || linkedSignatoryTitle || "";

    return {
      ...sessionUser,
      signatureUrl: finalSignatureUrl,
      signatureName: finalSignatureName,
      signatureDepartment: finalSignatureDepartment,
      isLinkedSignatory,
      customRole: customRoleAssignment ? {
        id: customRoleAssignment.roleId,
        nameAr: customRoleAssignment.roleNameAr,
        nameEn: customRoleAssignment.roleNameEn,
        isActive: customRoleAssignment.isActive,
      } : null,
      permissions,
    };
  }),

  // إنشاء موظف جديد (للمدراء فقط)
  createEmployee: protectedProcedure
    .input(createEmployeeSchema)
    .mutation(async ({ input, ctx }) => {
      // التحقق من الصلاحية
      if (!["super_admin", "system_admin"].includes(ctx.user.role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لإنشاء موظفين" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من عدم وجود المستخدم
      const existingUser = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
      if (existingUser.length > 0) {
        throw new TRPCError({ code: "CONFLICT", message: "البريد الإلكتروني مسجل مسبقاً" });
      }

      // إنشاء salt وتشفير كلمة المرور
      const passwordHash = await createPasswordHash(input.password);

      // إنشاء المستخدم الجديد
      const result = await db.insert(users).values({
        email: input.email,
        passwordHash,
        name: input.name,
        phone: input.phone || null,
        nationalId: input.nationalId || null,
        role: input.role,
        status: "active", // الموظفون نشطون مباشرة
        loginMethod: "local",
      });

      const userId = Number(result[0].insertId);

      // إنشاء سجل الموظف
      if (input.employeeNumber || input.department || input.position) {
        await db.insert(employees).values({
          userId: userId,
          employeeNumber: input.employeeNumber || null,
          department: input.department || null,
          position: input.position || null,
        });
      }

      // تسجيل في سجل التدقيق
      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "employee_created",
        entityType: "user",
        entityId: userId,
        newValues: { email: input.email, name: input.name, role: input.role },
      });

      return { success: true, message: "تم إنشاء الموظف بنجاح", userId };
    }),

  // اعتماد مستخدم جديد
  approveUser: protectedProcedure
    .input(z.object({ userId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      // التحقق من الصلاحية
      const hasApprovePerm = await checkPermission(ctx.user.id, "requester_accounts.approve");
      const isDefaultAllowedRole = ["super_admin", "system_admin"].includes(ctx.user.role);
      if (!isDefaultAllowedRole && !hasApprovePerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لاعتماد المستخدمين" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const userResult = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (userResult.length === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "المستخدم غير موجود" });
      }

      if (!isDefaultAllowedRole && userResult[0].role !== "service_requester") {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لاعتماد حساب موظف" });
      }
      await db.update(users).set({ status: "active" }).where(eq(users.id, input.userId));

      // تسجيل في سجل التدقيق
      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "user_approved",
        entityType: "user",
        entityId: input.userId,
        oldValues: { status: userResult[0].status },
        newValues: { status: "active" },
      });

      return { success: true, message: "تم اعتماد المستخدم بنجاح" };
    }),

  // رفض مستخدم
  rejectUser: protectedProcedure
    .input(z.object({ userId: z.number(), reason: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      const hasApprovePerm = await checkPermission(ctx.user.id, "requester_accounts.approve");
      const isDefaultAllowedRole = ["super_admin", "system_admin"].includes(ctx.user.role);
      if (!isDefaultAllowedRole && !hasApprovePerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لرفض المستخدمين" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      await db.update(users).set({ status: "blocked" }).where(eq(users.id, input.userId));

      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "user_rejected",
        entityType: "user",
        entityId: input.userId,
        newValues: { status: "blocked", reason: input.reason },
      });

      return { success: true, message: "تم رفض المستخدم" };
    }),

  // تعليق مستخدم
  suspendUser: protectedProcedure
    .input(z.object({ userId: z.number(), reason: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      if (!["super_admin", "system_admin"].includes(ctx.user.role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لتعليق المستخدمين" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      await db.update(users).set({ status: "suspended" }).where(eq(users.id, input.userId));

      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "user_suspended",
        entityType: "user",
        entityId: input.userId,
        newValues: { status: "suspended", reason: input.reason },
      });

      return { success: true, message: "تم تعليق المستخدم" };
    }),

  // تغيير دور المستخدم
  changeUserRole: protectedProcedure
    .input(z.object({
      userId: z.number(),
      newRole: z.enum([
        "super_admin",
        "system_admin",
        "projects_office",
        "field_team",
        "quick_response",
        "financial",
        "project_manager",
        "corporate_comm",
        "service_requester",
      ]),
    }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "super_admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "فقط المدير العام يمكنه تغيير الأدوار" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const userResult = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (userResult.length === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "المستخدم غير موجود" });
      }

      const oldRole = userResult[0].role;
      await db.update(users).set({ role: input.newRole }).where(eq(users.id, input.userId));

      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "user_role_changed",
        entityType: "user",
        entityId: input.userId,
        oldValues: { role: oldRole },
        newValues: { role: input.newRole },
      });

      return { success: true, message: "تم تغيير دور المستخدم بنجاح" };
    }),

  // الحصول على قائمة المستخدمين قيد الانتظار
  getPendingUsers: protectedProcedure.query(async ({ ctx }) => {
    const isExecDirector =
      ["general_manager", "executive_director"].includes(ctx.user.role) ||
      (ctx.user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
      (ctx.user as any)?.customRole?.nameEn?.toLowerCase() === "executive director";

    const hasDashboardView = ctx.user.role === "dashboard_viewer" || 
                             await checkPermission(ctx.user.id, "information_dashboard.view") || 
                             await checkPermission(ctx.user.id, "information_dashboard");
    if (!["super_admin", "system_admin", "projects_office", "general_manager", "executive_director"].includes(ctx.user.role) && !isExecDirector && !hasDashboardView) {
      throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض المستخدمين" });
    }

    const db = await getDb();
    if (!db) return [];

    return await db.select().from(users).where(and(eq(users.status, "pending"), isNull(users.deletedAt))).orderBy(asc(users.createdAt));
  }),

  // الحصول على جميع المستخدمين
  getAllUsers: protectedProcedure
    .input(z.object({
      role: z.string().optional(),
      status: z.string().optional(),
    }).optional())
    .query(async ({ ctx, input }) => {
      const isExecDirector =
        ["general_manager", "executive_director"].includes(ctx.user.role) ||
        (ctx.user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
        (ctx.user as any)?.customRole?.nameEn?.toLowerCase() === "executive director";

      if (!["super_admin", "system_admin", "projects_office", "general_manager", "executive_director"].includes(ctx.user.role) && !isExecDirector) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض المستخدمين" });
      }

      const db = await getDb();
      if (!db) return [];

      let query = db.select().from(users).where(isNull(users.deletedAt));
      
      // يمكن إضافة فلاتر هنا حسب الحاجة
      return await query;
    }),

  // الحصول على بيانات مستخدم معين
  getUserById: protectedProcedure
    .input(z.object({
      userId: z.number(),
    }))
    .query(async ({ ctx, input }) => {
      // التحقق من الصلاحية
      const hasViewPermission = await checkPermission(ctx.user.id, "users.view");
      if (!['super_admin', 'system_admin', 'projects_office'].includes(ctx.user.role) && !hasViewPermission) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'ليس لديك صلاحية لعرض بيانات المستخدمين' });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'قاعدة البيانات غير متاحة' });

      const userResult = await db.select().from(users).where(and(eq(users.id, input.userId), isNull(users.deletedAt))).limit(1);
      if (userResult.length === 0) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'المستخدم غير موجود' });
      }

      return userResult[0];
    }),

  // تحديث الملف الشخصي
  updateProfile: protectedProcedure
    .input(z.object({
      name: z.string().min(2, "الاسم يجب أن يكون حرفين على الأقل").max(60, "الاسم يجب ألا يتجاوز 60 حرف").optional(),
      phone: z.string().optional(),
      city: z.string().optional(),
      signatureName: z.string().optional(),
      signatureDepartment: z.string().optional(),
      signatureUrl: z.string().optional(),
      showSignatureInDocuments: z.boolean().optional(),
      bankName: z.string().optional(),
      bankAccountName: z.string().optional(),
      bankIban: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const updateData: Record<string, unknown> = {};
      if (input.name) updateData.name = input.name;
      if (input.phone !== undefined) updateData.phone = input.phone;
      if (input.city !== undefined) updateData.city = input.city;
      if (input.signatureName !== undefined) updateData.signatureName = input.signatureName;
      if (input.signatureDepartment !== undefined) updateData.signatureDepartment = input.signatureDepartment;
      if (input.signatureUrl !== undefined) updateData.signatureUrl = input.signatureUrl;
      if (input.showSignatureInDocuments !== undefined) updateData.showSignatureInDocuments = input.showSignatureInDocuments;
      if (input.bankName !== undefined) updateData.bankName = input.bankName;
      if (input.bankAccountName !== undefined) updateData.bankAccountName = input.bankAccountName;
      if (input.bankIban !== undefined) updateData.bankIban = input.bankIban;

      if (Object.keys(updateData).length > 0) {
        await db.update(users).set(updateData).where(eq(users.id, ctx.user.id));
      }

      return { success: true, message: "تم تحديث الملف الشخصي بنجاح" };
    }),

  // رفع التوقيع الرقمي (يتم رفعه لـ OneDrive عند ضبطه أو التخزين المحلي)
  uploadSignature: protectedProcedure
    .input(z.object({
      fileData: z.string(), // Base64 encoded file
      fileName: z.string(),
      mimeType: z.string(),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const allowedMimes = [
        "image/jpeg", "image/png", "image/webp", "image/jpg", "image/pjpeg", "image/x-png", "image/svg+xml",
        "image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence", "image/x-heic",
        "application/heic", "application/octet-stream", ""
      ];
      const allowedExts = ["jpg", "jpeg", "png", "webp", "svg", "heic", "heif"];
      const extension = input.fileName.split(".").pop()?.toLowerCase() || "png";

      if (!allowedMimes.includes(input.mimeType) && !allowedExts.includes(extension)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "الملف المرفوع ليس صورة توقيع صالحة. يُسمح فقط بصور (PNG, JPG, WEBP, SVG, HEIC, HEIF)."
        });
      }

      const { storagePut } = await import("../storage");

      const base64Data = input.fileData.replace(/^data:[^;]+;base64,/, "");
      const buffer = Buffer.from(base64Data, "base64");

      const timestamp = Date.now();
      const randomSuffix = Math.random().toString(36).substring(2, 8);
      const fileKey = `signatures/user-${ctx.user.id}-${timestamp}-${randomSuffix}.${extension}`;

      let url: string;
      try {
        const result = await storagePut(fileKey, buffer, input.mimeType);
        url = result.url;
      } catch (error: any) {
        console.error('[uploadSignature] Storage error:', error);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `فشل رفع التوقيع: ${error?.message || 'خطأ في التخزين'}` });
      }

      // محاولة إضافة العمود لو لم يكن موجهاً مسبقاً
      try {
        await db.execute(sql`ALTER TABLE users ADD COLUMN signatureUrl TEXT;`);
      } catch (e) {
        // Ignored if column already exists
      }

      await db.update(users).set({ signatureUrl: url, showSignatureInDocuments: true }).where(eq(users.id, ctx.user.id));

      // تحديث التوقيع الرقمي في جدول المفوضين signatories لو كان المستخدم مفوضاً
      try {
        const signatoryConds = [eq(signatories.userId, ctx.user.id)];
        if (ctx.user.email) {
          signatoryConds.push(
            and(
              sql`length(${signatories.email}) > 0`,
              eq(signatories.email, ctx.user.email)
            )!
          );
        }
        const whereClause = signatoryConds.length === 1 ? signatoryConds[0] : or(...signatoryConds)!;
        await db.update(signatories)
          .set({ signatureUrl: url })
          .where(whereClause);
      } catch (e) {
        console.error('[uploadSignature] Failed to sync signatory table:', e);
      }

      return { success: true, url, message: "تم رفع التوقيع الرقمي بنجاح" };
    }),

  // حذف التوقيع الرقمي
  removeSignature: protectedProcedure
    .mutation(async ({ ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      await db.update(users).set({ signatureUrl: null }).where(eq(users.id, ctx.user.id));

      // حذف التوقيع الرقمي في جدول المفوضين signatories لو كان المستخدم مفوضاً
      try {
        const signatoryConds = [eq(signatories.userId, ctx.user.id)];
        if (ctx.user.email) {
          signatoryConds.push(
            and(
              sql`length(${signatories.email}) > 0`,
              eq(signatories.email, ctx.user.email)
            )!
          );
        }
        const whereClause = signatoryConds.length === 1 ? signatoryConds[0] : or(...signatoryConds)!;
        await db.update(signatories)
          .set({ signatureUrl: null })
          .where(whereClause);
      } catch (e) {
        console.error('[removeSignature] Failed to sync signatory table:', e);
      }

      return { success: true, message: "تم حذف التوقيع الرقمي بنجاح" };
    }),


  // تغيير كلمة المرور
  changePassword: protectedProcedure
    .input(z.object({
      currentPassword: z.string().min(1).max(1024),
      newPassword,
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const userResult = await db.select().from(users).where(eq(users.id, ctx.user.id)).limit(1);
      if (userResult.length === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "المستخدم غير موجود" });
      }

      if (!userResult[0].passwordHash) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "هذا الحساب لا يحتوي على كلمة مرور مسجلة (قد يكون مسجلاً عبر نظام خارجي)" });
      }

      if (!await verifyPassword(input.currentPassword, userResult[0].passwordHash)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "كلمة المرور الحالية غير صحيحة" });
      }

      const user = userResult[0];
      const passwordHash = await createPasswordHash(input.newPassword);
      const key = getLocalSessionKey();
      const token = key ? await signLocalSession({ ...user, passwordHash }, key) : null;
      await withAuthErrors(() => db.transaction(async tx => {
        const [updated] = await tx.update(users).set({ passwordHash }).where(and(
          eq(users.id, user.id), eq(users.passwordHash, user.passwordHash!),
        ));
        if (updated.affectedRows !== 1) throw new TRPCError({ code: "CONFLICT", message: "تعذر تحديث كلمة المرور. يرجى إعادة المحاولة." });
        await tx.insert(auditLogs).values({
          userId: user.id, action: "password_changed", entityType: "user", entityId: user.id,
        });
      }));
      if (token) setLocalSessionCookie(ctx, token);

      return { success: true, message: "تم تغيير كلمة المرور بنجاح" };
    }),

  // إعادة تعيين كلمة المرور (للمدراء فقط)
  resetUserPassword: protectedProcedure
    .input(z.object({
      userId: z.number(),
      newPassword,
    }))
    .mutation(async ({ input, ctx }) => {
      // التحقق من الصلاحية - فقط المدراء يمكنهم إعادة تعيين كلمات المرور
      if (!["super_admin", "system_admin"].includes(ctx.user.role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لإعادة تعيين كلمات المرور" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من وجود المستخدم
      const userResult = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (userResult.length === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "المستخدم غير موجود" });
      }

      const targetUser = userResult[0];

      // إنشاء salt جديد وتشفير كلمة المرور
      const passwordHash = await createPasswordHash(input.newPassword);

      await db.update(users).set({ 
        passwordHash,
        loginMethod: "local"
      }).where(eq(users.id, input.userId));

      // تسجيل في سجل التدقيق
      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "password_reset_by_admin",
        entityType: "user",
        entityId: input.userId,
        newValues: { resetBy: ctx.user.email, targetUser: targetUser.email },
      });

      return { success: true, message: "تم إعادة تعيين كلمة المرور بنجاح" };
    }),

  // تعيين كلمة مرور للمستخدم (للمستخدمين الذين سجلوا عبر OAuth)
  setPassword: protectedProcedure
    .input(z.object({
      newPassword,
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // إنشاء salt جديد وتشفير كلمة المرور
      const passwordHash = await createPasswordHash(input.newPassword);

      await db.update(users).set({ 
        passwordHash,
        loginMethod: "local"
      }).where(eq(users.id, ctx.user.id));

      // تسجيل في سجل التدقيق
      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "password_set",
        entityType: "user",
        entityId: ctx.user.id,
      });

      return { success: true, message: "تم تعيين كلمة المرور بنجاح" };
    }),

  // منح استثناء لتسجيل مسجد إضافي (للمدراء فقط)
  grantMosqueExemption: protectedProcedure
    .input(z.object({
      userId: z.number(),
      exemptions: z.number().min(1).max(10).default(1), // عدد الاستثناءات الممنوحة
      reason: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      // التحقق من صلاحية المستخدم (مدراء فقط)
      if (!["super_admin", "system_admin", "projects_office"].includes(ctx.user.role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لمنح الاستثناءات" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من وجود المستخدم
      const targetUser = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (targetUser.length === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "المستخدم غير موجود" });
      }

      // التحقق من أن المستخدم طالب خدمة
      if (targetUser[0].role !== "service_requester") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "يمكن منح الاستثناءات لطالبي الخدمة فقط" });
      }

      // تحديث عدد الاستثناءات
      const currentExemptions = targetUser[0].mosqueExemptions || 0;
      const newExemptions = currentExemptions + input.exemptions;

      await db.update(users).set({ mosqueExemptions: newExemptions }).where(eq(users.id, input.userId));

      // تسجيل في سجل التدقيق
      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "mosque_exemption_granted",
        entityType: "user",
        entityId: input.userId,
        newValues: { 
          exemptionsGranted: input.exemptions, 
          totalExemptions: newExemptions,
          reason: input.reason || "لم يتم تحديد سبب",
          grantedBy: ctx.user.email 
        },
      });

      return { 
        success: true, 
        message: `تم منح ${input.exemptions} استثناء للمستخدم. إجمالي الاستثناءات: ${newExemptions}`,
        totalExemptions: newExemptions
      };
    }),

  // إلغاء استثناء (للمدراء فقط)
  revokeMosqueExemption: protectedProcedure
    .input(z.object({
      userId: z.number(),
      exemptions: z.number().min(1).default(1), // عدد الاستثناءات الملغاة
      reason: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      // التحقق من صلاحية المستخدم (مدراء فقط)
      if (!["super_admin", "system_admin", "projects_office"].includes(ctx.user.role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لإلغاء الاستثناءات" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من وجود المستخدم
      const targetUser = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (targetUser.length === 0) {
        throw new TRPCError({ code: "NOT_FOUND", message: "المستخدم غير موجود" });
      }

      const currentExemptions = targetUser[0].mosqueExemptions || 0;
      const newExemptions = Math.max(0, currentExemptions - input.exemptions);

      await db.update(users).set({ mosqueExemptions: newExemptions }).where(eq(users.id, input.userId));

      // تسجيل في سجل التدقيق
      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "mosque_exemption_revoked",
        entityType: "user",
        entityId: input.userId,
        newValues: { 
          exemptionsRevoked: input.exemptions, 
          totalExemptions: newExemptions,
          reason: input.reason || "لم يتم تحديد سبب",
          revokedBy: ctx.user.email 
        },
      });

      return { 
        success: true, 
        message: `تم إلغاء ${input.exemptions} استثناء. الاستثناءات المتبقية: ${newExemptions}`,
        totalExemptions: newExemptions
      };
    }),

  // طلب إعادة تعيين كلمة المرور (إرسال كود 4 أرقام)
  requestPasswordReset: publicProcedure.input(z.object({ email: accountEmail }))
    .mutation(({ input, ctx }) => withAuthErrors(() => requestPasswordReset(input.email, ctx.req.ip))),

  verifyResetCode: publicProcedure.input(z.object({ email: accountEmail, code: resetCode }))
    .mutation(({ input, ctx }) => withAuthErrors(() => verifyResetCode(input.email, input.code, ctx.req.ip))),

  resetPasswordWithCode: publicProcedure.input(z.object({ email: accountEmail, code: resetCode, newPassword }))
    .mutation(({ input, ctx }) => withAuthErrors(() => resetPasswordWithCode(input.email, input.code, input.newPassword, ctx.req.ip))),
});
