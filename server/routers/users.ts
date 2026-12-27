import { z } from "zod";
import { router, protectedProcedure } from "../_core/trpc";
import { permissionProcedure } from "../permissions";
import { getDb } from "../db";
import { users, employees, userRoleAssignments, roles, auditLogs, mosques, mosqueRequests, fieldVisitReports } from "../../drizzle/schema";
import { eq, count, and, inArray, notInArray, desc, like, or, sql, isNull, isNotNull, ne } from "drizzle-orm";
import { getRequestLifecycleCategory, isRequestActive } from "@shared/mosqueRequests";
import { TRPCError } from "@trpc/server";
import { randomBytes, pbkdf2Sync } from "crypto";
import { createPasswordHash } from "../modules/auth/auth.password";
import { databaseErrorHasCode } from "../modules/auth/auth.repository";
import { withAuthErrors } from "../modules/auth/auth.service";
import { accountEmail } from "../modules/auth/auth.validation";

function hashPassword(password: string, salt: string): string {
  return pbkdf2Sync(password, salt, 1000, 64, "sha512").toString("hex");
}

const STAFF_ROLES = [
  "super_admin",
  "system_admin",
  "board_chairman",
  "board_member",
  "general_manager",
  "executive_director",
  "projects_office",
  "field_team",
  "quick_response",
  "financial",
  "financial_manager",
  "project_manager",
  "corporate_comm",
] as const;

export const usersRouter = router({
  // Get paginated users (staff only by default)
  getAll: protectedProcedure
    .input(z.object({
      page: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(2000).default(20),
      search: z.string().optional(),
      status: z.enum(["all", "pending", "active", "suspended", "blocked"]).optional(),
      role: z.string().optional(),
      roles: z.array(z.string()).optional(),
      includeAll: z.boolean().default(false),
      permission: z.string().optional(),
    }).optional().default({ page: 1, limit: 20, includeAll: false }))
    .query(async ({ input, ctx }) => {
      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      const hasUsersView = userPermissions.includes("users.view");
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);

      if (!hasUsersView && !isAdmin && ctx.user.role === "service_requester") {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية عرض المستخدمين" });
      }

      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      const { page, limit, search, status, role, roles: inputRoles, includeAll, permission } = input;
      const trimmedSearch = search?.trim();
      const offset = (page - 1) * limit;

      let items: any[] = [];
      let totalCount = 0;
      let filteredTotal = 0;
      let activeCount = 0;
      let suspendedCount = 0;
      let pendingCount = 0;

      if (permission) {
        let whereClause: any = eq(users.status, "active");
        if (role) {
          whereClause = and(whereClause, eq(users.role, role as any));
        } else if (!includeAll) {
          const excludedRoles = ["service_requester", "imam", "muezzin"] as any[];
          whereClause = and(whereClause, notInArray(users.role, excludedRoles));
        }
        
        if (trimmedSearch) {
          const searchClause = or(
            like(users.name, `%${trimmedSearch}%`),
            like(users.email, `%${trimmedSearch}%`),
            like(users.phone, `%${trimmedSearch}%`)
          );
          whereClause = and(whereClause, searchClause);
        }

        const allActiveStaff = await db.select().from(users).where(whereClause);
        
        const { calculateUserPermissions } = await import("../permissions");
        const matchedUsers = [];
        for (const u of allActiveStaff) {
          const userPerms = await calculateUserPermissions(u.id);
          const hasRole = inputRoles && inputRoles.length > 0 && inputRoles.includes(u.role);
          if (userPerms.includes(permission) || (permission !== "projects.assign_as_manager" && hasRole)) {
            matchedUsers.push(u);
          }
        }

        totalCount = matchedUsers.length;
        filteredTotal = totalCount;
        activeCount = totalCount;
        
        // Sorting similarly (admins first, then current user, then others)
        matchedUsers.sort((a, b) => {
          const getWeight = (u: any) => {
            if (u.role === 'super_admin') return 0;
            if (u.role === 'system_admin') return 1;
            if (u.id === ctx.user.id) return 2;
            return 3;
          };
          const weightDiff = getWeight(a) - getWeight(b);
          if (weightDiff !== 0) return weightDiff;
          return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        });

        items = matchedUsers.slice(offset, offset + limit);
      } else {
        // تصفية المستخدمين
        let whereClause: any = undefined;
        
        if (role) {
          whereClause = eq(users.role, role as any);
        } else if (inputRoles && inputRoles.length > 0) {
          whereClause = inArray(users.role, inputRoles as any[]);
        } else if (!includeAll) {
          // الافتراضي هو استبعاد أدوار طالبي الخدمة من القائمة العامة للموظفين
          const excludedRoles = ["service_requester", "imam", "muezzin"] as any[];
          whereClause = notInArray(users.role, excludedRoles);
        }
        
        if (trimmedSearch) {
          const searchClause = or(
            like(users.name, `%${trimmedSearch}%`),
            like(users.email, `%${trimmedSearch}%`),
            like(users.phone, `%${trimmedSearch}%`)
          );
          whereClause = whereClause ? and(whereClause, searchClause) : searchClause;
        }

        // جلب العدد الإجمالي والإحصائيات حسب البحث
        const [countResult] = await db
          .select({ value: count() })
          .from(users)
          .where(whereClause);
        totalCount = countResult.value;
        
        const activeCondition = whereClause ? and(whereClause, eq(users.status, "active")) : eq(users.status, "active");
        const suspendedCondition = whereClause ? and(whereClause, eq(users.status, "suspended")) : eq(users.status, "suspended");
        const pendingCondition = whereClause ? and(whereClause, eq(users.status, "pending")) : eq(users.status, "pending");

        const [activeResult] = await db
          .select({ value: count() })
          .from(users)
          .where(activeCondition);
        activeCount = activeResult.value;

        const [suspendedResult] = await db
          .select({ value: count() })
          .from(users)
          .where(suspendedCondition);
        suspendedCount = suspendedResult.value;

        const [pendingResult] = await db
          .select({ value: count() })
          .from(users)
          .where(pendingCondition);
        pendingCount = pendingResult.value;

        const paginatedWhereClause = status && status !== "all"
          ? (whereClause ? and(whereClause, eq(users.status, status as any)) : eq(users.status, status as any))
          : whereClause;

        if (status && status !== "all") {
          const [filteredCountResult] = await db
            .select({ value: count() })
            .from(users)
            .where(paginatedWhereClause);
          filteredTotal = filteredCountResult.value;
        } else {
          filteredTotal = totalCount;
        }

        // جلب البيانات مع الترتيب والتقسيم
        items = await db
          .select()
          .from(users)
          .where(paginatedWhereClause)
          .orderBy(
            sql`CASE 
              WHEN ${users.role} = 'super_admin' THEN 0
              WHEN ${users.role} = 'system_admin' THEN 1
              WHEN ${users.id} = ${ctx.user.id} THEN 2 
              ELSE 3 
            END ASC`,
            desc(users.createdAt)
          )
          .limit(limit)
          .offset(offset);
      }

      // جلب الأدوار المخصصة والأساسية لكل مستخدم
      const userIds = items.map((u) => u.id);
      let customRoleMap: Record<number, { id: string; nameAr: string }> = {};

      if (userIds.length > 0) {
        const assignments = await db
          .select({
            userId: userRoleAssignments.userId,
            roleId: userRoleAssignments.roleId,
            roleNameAr: roles.nameAr,
          })
          .from(userRoleAssignments)
          .leftJoin(roles, eq(userRoleAssignments.roleId, roles.id))
          .where(
            sql`${userRoleAssignments.userId} IN (${sql.join(userIds.map((id) => sql`${id}`), sql`, `)})`
          );

        const builtinRoleLabels: Record<string, string> = {
          board_chairman: "رئيس مجلس الإدارة",
          board_member: "عضو مجلس الإدارة",
          general_manager: "المدير التنفيذي",
          executive_director: "المدير التنفيذي",
          system_admin: "مدير نظام",
          super_admin: "المدير العام",
          projects_office: "مكتب المشاريع",
          project_manager: "مدير المشاريع",
          financial: "الإدارة المالية",
          field_team: "فريق ميداني",
          quick_response: "فريق الاستجابة السريعة",
          corporate_comm: "الاتصال المؤسسي",
          service_requester: "طالب خدمة",
        };

        for (const a of assignments) {
          if (a.userId !== null) {
            const resolvedName = a.roleNameAr || builtinRoleLabels[a.roleId] || a.roleId;
            customRoleMap[a.userId] = { id: a.roleId, nameAr: resolvedName };
          }
        }
      }

      // إثراء كل مستخدم ببيانات الدور إن وُجد
      const enrichedItems = items.map(({ passwordHash: _passwordHash, ...user }) => ({
        ...user,
        customRole: customRoleMap[user.id] ?? null,
      }));

      return {
        items: enrichedItems,
        totalCount,
        filteredTotal,
        activeCount,
        suspendedCount,
        pendingCount,
        totalPages: Math.max(1, Math.ceil(filteredTotal / limit)),
      };
    }),

  // Get user by ID
  getById: permissionProcedure(["users.view", "requester_accounts.view", "requester_accounts.view_details"])
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, input.id))
        .limit(1);
      if (!user) return undefined;
      const { passwordHash: _passwordHash, ...profile } = user;
      return profile;
    }),

  // Get activity records (mosques and requests) associated with a requester
  getRequesterRelatedActivity: protectedProcedure
    .input(z.object({ userId: z.number() }))
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database connection failed" });

      const isSelf = ctx.user.id === input.userId;
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      const canView = isSelf || isAdmin || 
        userPermissions.includes("users.view") || 
        userPermissions.includes("requester_accounts.view_details") ||
        userPermissions.includes("requester_accounts.view");

      if (!canView) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض هذا السجل" });
      }

      // جلب بيانات المستخدم لمعرفة رقم الجوال والبريد
      const [targetUser] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (!targetUser) {
        return {
          mosques: [],
          requests: [],
          summary: {
            totalRequests: 0,
            activeRequestsCount: 0,
            previousRequestsCount: 0,
            closedRequestsCount: 0,
            rejectedRequestsCount: 0,
            hasMultipleRequests: false,
            mosquesCount: 0,
            multiRequestMosquesCount: 0,
          },
          imamEvaluations: [],
          imamRatingSummary: { averageRating: null, totalRatings: 0 },
        };
      }

      // جلب المساجد المسجلة بواسطة المستخدم أو المرتبطة ببياناته
      const mosqueConditions: any[] = [eq(mosques.registeredBy, input.userId)];
      if (targetUser.phone?.trim()) {
        mosqueConditions.push(eq(mosques.imamPhone, targetUser.phone.trim()));
      }
      if (targetUser.email?.trim()) {
        mosqueConditions.push(eq(mosques.imamEmail, targetUser.email.trim()));
      }

      const mosquesList = await db
        .select({
          id: mosques.id,
          name: mosques.name,
          city: mosques.city,
          governorate: mosques.governorate,
          district: mosques.district,
          capacity: mosques.capacity,
          approvalStatus: mosques.approvalStatus,
          createdAt: mosques.createdAt,
          imamName: mosques.imamName,
          imamPhone: mosques.imamPhone,
        })
        .from(mosques)
        .where(or(...mosqueConditions))
        .orderBy(desc(mosques.createdAt));

      const mosqueIds = mosquesList.map(m => m.id);

      // جلب الطلبات المرتبطة بالمستخدم (إما هو مقدم الطلب أو مساجده)
      const requestConditions: any[] = [eq(mosqueRequests.userId, input.userId)];
      if (mosqueIds.length > 0) {
        requestConditions.push(inArray(mosqueRequests.mosqueId, mosqueIds));
      }

      const rawRequests = await db
        .select({
          id: mosqueRequests.id,
          requestNumber: mosqueRequests.requestNumber,
          mosqueId: mosqueRequests.mosqueId,
          mosqueName: mosques.name,
          programType: mosqueRequests.programType,
          currentStage: mosqueRequests.currentStage,
          status: mosqueRequests.status,
          closureStatus: mosqueRequests.closureStatus,
          technicalEvalDecision: mosqueRequests.technicalEvalDecision,
          requestTrack: mosqueRequests.requestTrack,
          completedAt: mosqueRequests.completedAt,
          createdAt: mosqueRequests.createdAt,
        })
        .from(mosqueRequests)
        .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
        .where(or(...requestConditions))
        .orderBy(desc(mosqueRequests.createdAt));

      // حساب عدد الطلبات لكل مسجد مرتبط لمعرفة المساجد متعددة الطلبات
      const mosqueCountsMap = new Map<number, { total: number; active: number }>();
      for (const req of rawRequests) {
        if (!req.mosqueId) continue;
        const curr = mosqueCountsMap.get(req.mosqueId) || { total: 0, active: 0 };
        curr.total += 1;
        if (isRequestActive(req)) curr.active += 1;
        mosqueCountsMap.set(req.mosqueId, curr);
      }

      const requestsList = rawRequests.map((req) => {
        const lifecycleCategory = getRequestLifecycleCategory(req);
        const active = lifecycleCategory === "active";
        const mosqueCounts = req.mosqueId ? mosqueCountsMap.get(req.mosqueId) : undefined;
        return {
          ...req,
          isActive: active,
          lifecycleCategory,
          mosqueRequestsCount: mosqueCounts?.total || 1,
        };
      });

      const enrichedMosques = mosquesList.map((m) => {
        const counts = mosqueCountsMap.get(m.id) || { total: 0, active: 0 };
        return {
          ...m,
          requestsCount: counts.total,
          activeRequestsCount: counts.active,
        };
      });

      const activeRequestsCount = requestsList.filter((r) => r.lifecycleCategory === "active").length;
      const closedRequestsCount = requestsList.filter((r) => r.lifecycleCategory === "closed").length;
      const rejectedRequestsCount = requestsList.filter((r) => r.lifecycleCategory === "rejected").length;
      const previousRequestsCount = closedRequestsCount + rejectedRequestsCount;
      const multiRequestMosquesCount = Array.from(mosqueCountsMap.values()).filter((c) => c.total > 1).length;

      // جلب تقييمات الفريق الميداني للإمام ومطابقة البيانات (للموظفين الداخليين فقط)
      let imamEvaluations: Array<{
        reportId: number;
        requestId: number;
        requestNumber: string;
        mosqueName: string | null;
        programType: string;
        rating: number | null;
        notes: string | null;
        evaluatorName: string | null;
        visitDate: Date | null;
        createdAt: Date;
      }> = [];
      let averageRating: number | null = null;
      let totalRatings = 0;

      const isInternalViewer = ctx.user.role !== "service_requester";
      const canSeeImamEvaluations = isInternalViewer || isSelf;
      const requestIds = requestsList.map((r) => r.id);
      if (canSeeImamEvaluations && requestIds.length > 0) {
        const evalRows = await db
          .select({
            reportId: fieldVisitReports.id,
            requestId: fieldVisitReports.requestId,
            requestNumber: mosqueRequests.requestNumber,
            mosqueName: mosques.name,
            programType: mosqueRequests.programType,
            rating: fieldVisitReports.beneficiaryInfoAccuracyRating,
            notes: fieldVisitReports.beneficiaryInfoAccuracyNotes,
            evaluatorName: users.name,
            visitDate: fieldVisitReports.visitDate,
            createdAt: fieldVisitReports.createdAt,
          })
          .from(fieldVisitReports)
          .innerJoin(mosqueRequests, eq(fieldVisitReports.requestId, mosqueRequests.id))
          .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
          .leftJoin(users, eq(fieldVisitReports.visitedBy, users.id))
          .where(
            and(
              inArray(fieldVisitReports.requestId, requestIds),
              or(
                isNotNull(fieldVisitReports.beneficiaryInfoAccuracyRating),
                isNotNull(fieldVisitReports.beneficiaryInfoAccuracyNotes)
              )
            )
          )
          .orderBy(desc(fieldVisitReports.createdAt));

        imamEvaluations = isInternalViewer
          ? evalRows
          : evalRows.map((e) => ({ ...e, evaluatorName: null }));
        const ratedOnly = evalRows.filter((e) => typeof e.rating === "number" && e.rating > 0);
        totalRatings = ratedOnly.length;
        if (totalRatings > 0) {
          const sum = ratedOnly.reduce((acc, e) => acc + Number(e.rating || 0), 0);
          averageRating = Math.round((sum / totalRatings) * 10) / 10;
        }
      }

      return {
        mosques: enrichedMosques,
        requests: requestsList,
        summary: {
          totalRequests: requestsList.length,
          activeRequestsCount,
          previousRequestsCount,
          closedRequestsCount,
          rejectedRequestsCount,
          hasMultipleRequests: requestsList.length > 1,
          mosquesCount: enrichedMosques.length,
          multiRequestMosquesCount,
        },
        imamEvaluations,
        imamRatingSummary: {
          averageRating,
          totalRatings,
        },
      };
    }),

  // Get user with employee info
  getWithEmployee: permissionProcedure("users.view")
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");
      const [user] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
      if (!user) return null;
      const [emp] = await db.select().from(employees).where(eq(employees.userId, input.id)).limit(1);
      const { passwordHash: _passwordHash, ...profile } = user;
      return { ...profile, employee: emp || null };
    }),

  createRequester: permissionProcedure("requester_accounts.create")
    .input(z.object({
      name: z.string().trim().min(2, "الاسم يجب أن يكون حرفين على الأقل").max(60),
      email: z.string().trim().toLowerCase().email("البريد الإلكتروني غير صحيح"),
      phone: z.string().trim().regex(/^05[0-9]{8}$/, "رقم الجوال يجب أن يكون بصيغة 05XXXXXXXX"),
      password: z.string().min(8, "كلمة المرور يجب أن تكون 8 أحرف على الأقل").max(128),
      nationalId: z.string().trim().max(20).optional(),
      city: z.string().trim().max(100).optional(),
      requesterType: z.enum(["imam", "muezzin"]),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });
      const [existingEmail] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1);
      if (existingEmail) throw new TRPCError({ code: "CONFLICT", message: "البريد الإلكتروني مسجل مسبقاً" });
      const [existingRequester] = await db.select({ id: users.id }).from(users).where(and(
        eq(users.role, "service_requester"), isNull(users.deletedAt),
        or(eq(users.phone, input.phone), input.nationalId ? eq(users.nationalId, input.nationalId) : undefined),
      )).limit(1);
      if (existingRequester) throw new TRPCError({ code: "CONFLICT", message: "رقم الجوال أو الهوية مسجل مسبقاً لمستفيد" });
      const salt = randomBytes(16).toString("hex");
      const passwordHash = `${salt}:${hashPassword(input.password, salt)}`;
      return db.transaction(async (tx) => {
        const [result] = await tx.insert(users).values({
          name: input.name, email: input.email, phone: input.phone, passwordHash,
          nationalId: input.nationalId || null, city: input.city || null,
          requesterType: input.requesterType, role: "service_requester", status: "pending", loginMethod: "local",
        });
        const id = Number(result.insertId);
        await tx.insert(auditLogs).values({
          userId: ctx.user.id, action: "requester_created", entityType: "user", entityId: id,
          newValues: { name: input.name, email: input.email, role: "service_requester", status: "pending" },
        });
        return { id, success: true };
      });
    }),

  // Create new user (staff)
  create: permissionProcedure("users.create")
    .input(
      z.object({
        name: z.string().min(2, "الاسم يجب أن يكون حرفين على الأقل").max(60, "الاسم يجب ألا يتجاوز 60 حرف"),
        email: accountEmail,
        password: z.string().min(6, "كلمة المرور يجب أن تكون 6 أحرف على الأقل").max(128),
        phone: z.string().optional(),
        // role accepts standard roles (including board_chairman, board_member) and custom role identifiers
        role: z.string().optional(),
        status: z.enum(["active", "pending", "suspended"]).default("active"),
        department: z.string().optional(),
        position: z.string().optional(),
        roleIds: z.array(z.string()).optional(), // أدوار مخصصة لتعيينها فوراً
      }).refine(
        (data) => !!data.role || (data.roleIds && data.roleIds.length > 0),
        { message: "يجب تحديد الدور الوظيفي أو دور مخصص على الأقل" }
      )
    )
    .mutation(({ input, ctx }) => withAuthErrors(async () => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      // التحقق من عدم تكرار البريد الإلكتروني بين موظفي الكادر
      const [existing] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(
          eq(users.email, input.email),
          ne(users.role, "service_requester"),
          isNull(users.deletedAt)
        ))
        .limit(1);
      if (existing) {
        throw new TRPCError({ code: "CONFLICT", message: "هذا البريد الإلكتروني مستخدم سابقاً لموظف آخر" });
      }

      // التحقق من عدم تكرار رقم الجوال بين موظفي الكادر
      if (input.phone && input.phone.trim() !== "") {
        const [existingPhone] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(
            eq(users.phone, input.phone),
            ne(users.role, "service_requester"),
            isNull(users.deletedAt)
          ))
          .limit(1);
        if (existingPhone) {
          throw new TRPCError({ code: "CONFLICT", message: "رقم الجوال هذا مستخدم سابقاً لموظف آخر" });
        }
      }

      // تشفير كلمة المرور
      const passwordHash = await createPasswordHash(input.password);

      // التحقق لمنع إنشاء أكثر من مدير تنفيذي واحد في النظام
      if (input.role === "general_manager" || input.role === "executive_director") {
        const [existingGM] = await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.role, ["general_manager" as any, "executive_director" as any]))
          .limit(1);
        if (existingGM) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `لا يمكن إضافة أكثر من مدير تنفيذي واحد في المنظومة (يوجد مدير تنفيذي بالفعل: ${existingGM.name})`,
          });
        }
      }

      // عند اختيار دور مخصص فقط (بدون دور أساسي)، نستخدم "projects_office" كقيمة محايدة
      // للحقل role في جدول users (المطلوب من DB)، ويُعدّ الدور الفعلي هو roleIds
      const effectiveRole = (input.role && input.role.trim() !== "")
        ? input.role
        : (input.roleIds && input.roleIds.length > 0 ? input.roleIds[0] : "projects_office");

      // إنشاء المستخدم
      try {
        return await db.transaction(async tx => {
          const [result] = await tx.insert(users).values({
            name: input.name,
            email: input.email,
            passwordHash,
            phone: input.phone || null,
            role: effectiveRole as any,
            status: input.status,
            loginMethod: "local",
          });

          const newUserId = Number(result.insertId);

          // إنشاء سجل موظف دائماً للكادر (بغض النظر عن نوع الدور)
          const isStaff = input.role ? STAFF_ROLES.includes(input.role as any) : true;
          if (isStaff || input.department || input.position) {
            // توليد رقم وظيفي: EMP-YYYY-ID
            const currentYear = new Date().getFullYear();
            const employeeNumber = `EMP-${currentYear}-${String(newUserId).padStart(4, "0")}`;

            await tx.insert(employees).values({
              userId: newUserId,
              employeeNumber,
              department: input.department || "الإدارة",
              position: input.position || "موظف",
              hireDate: new Date(),
            });
          }

          // تعيين الأدوار بجدول userRoleAssignments لضمان ربط الصلاحيات بالكامل في النظام
          const rolesToAssign = new Set<string>();
          if (effectiveRole && effectiveRole.trim() !== "") {
            rolesToAssign.add(effectiveRole);
          }
          if (input.roleIds && input.roleIds.length > 0) {
            input.roleIds.forEach((r) => rolesToAssign.add(r));
          }

          for (const roleId of Array.from(rolesToAssign)) {
            await tx.insert(userRoleAssignments).values({
              userId: newUserId,
              roleId,
              assignedBy: ctx.user.id,
            }).catch(() => {}); // تجاهل التكرار
          }

          return { success: true, userId: newUserId };
        });
      } catch (error) {
        if (databaseErrorHasCode(error, "ER_DUP_ENTRY")) {
          throw new TRPCError({ code: "CONFLICT", message: "البريد الإلكتروني مسجل مسبقاً" });
        }
        throw error;
      }
    })),

  // Toggle user status
  toggleStatus: permissionProcedure([
    "users.suspend", "staff_users.suspend", "users.activate", "staff_users.activate",
    "requester_accounts.approve", "requester_accounts.suspend",
  ])
    .input(
      z.object({
        userId: z.number(),
        status: z.enum(["active", "pending", "suspended", "blocked"]),
        notes: z.string().optional(),
        notesRequiredType: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.userId === ctx.user.id) {
        throw new TRPCError({ 
          code: "FORBIDDEN", 
          message: "لا يمكنك تغيير حالة حسابك الخاص من هنا" 
        });
      }

      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      // التحقق لمنع إيقاف حساب المدير العام
      const [targetUser] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (targetUser && targetUser.role === 'super_admin') {
        throw new TRPCError({ 
          code: "FORBIDDEN", 
          message: "لا يمكن إيقاف أو تنشيط حساب المدير العام" 
        });
      }

      // التحقق الدقيق من الصلاحيات حسب نوع العملية (إيقاف أم تنشيط)
      const { checkPermission } = await import("../permissions");
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);

      if (input.status === "suspended" || input.status === "blocked") {
        const canSuspend = isAdmin ||
          (await checkPermission(ctx.user.id, "users.suspend")) ||
          (await checkPermission(ctx.user.id, "staff_users.suspend")) ||
          (targetUser?.role === "service_requester" && (await checkPermission(ctx.user.id, "requester_accounts.suspend")));
        if (!canSuspend) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "غير مصرح لك بإيقاف الحساب (تتطلب صلاحية إيقاف الحساب)"
          });
        }
      } else if (input.status === "active") {
        const canActivate = isAdmin ||
          (await checkPermission(ctx.user.id, "users.activate")) ||
          (await checkPermission(ctx.user.id, "staff_users.activate")) ||
          (targetUser?.role === "service_requester" && (await checkPermission(ctx.user.id, "requester_accounts.approve")));
        if (!canActivate) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "غير مصرح لك بتنشيط الحساب (تتطلب صلاحية تنشيط الحساب)"
          });
        }
      } else if (input.status === "pending") {
        // صلاحيات المستفيدين لا تمنح حق إعادة الحسابات إلى حالة الانتظار.
        const canResetStatus = isAdmin ||
          (await checkPermission(ctx.user.id, "users.suspend")) ||
          (await checkPermission(ctx.user.id, "staff_users.suspend")) ||
          (await checkPermission(ctx.user.id, "users.activate")) ||
          (await checkPermission(ctx.user.id, "staff_users.activate"));
        if (!canResetStatus) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "غير مصرح لك بإعادة الحساب إلى حالة الانتظار"
          });
        }
      }

      const updateData: any = { status: input.status };
      if (input.notes !== undefined) {
        updateData.adminNotes = input.notes;
      }
      if (input.notesRequiredType !== undefined) {
        updateData.notesRequiredType = input.notesRequiredType;
      }

      await db
        .update(users)
        .set(updateData)
        .where(eq(users.id, input.userId));

      // Fetch user to get their email and name for notifications
      const [updatedUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);

      if (updatedUser) {
        let notifTitle = "";
        let notifMessage = "";
        let triggerId = "";
        
        if (input.status === "active") {
          notifTitle = "تم اعتماد حسابك في بوابة تمام";
          notifMessage = `مرحباً ${updatedUser.name}، تم اعتماد وتفعيل حسابك بنجاح في بوابة تمام. يمكنك الآن تسجيل الدخول والاستفادة من الخدمات.`;
          triggerId = "beneficiary_account_approved";
        } else if (input.status === "suspended") {
          notifTitle = "تم تعليق/رفض حسابك في بوابة تمام";
          notifMessage = `مرحباً ${updatedUser.name}، نود إفادتك بأنه تم تعليق/رفض حسابك في بوابة تمام بسبب: ${input.notes || "لا توجد ملاحظات إضافية"}. يرجى مراجعة البوابة وتعديل المطلوب.`;
          triggerId = "beneficiary_account_suspended";
        }

        if (notifTitle) {
          import("./notifications").then(({ createNotification }) => {
            createNotification({
              userId: updatedUser.id,
              type: "system",
              title: notifTitle,
              message: notifMessage,
              relatedType: "user",
              relatedId: updatedUser.id,
              triggerId,
            }).catch((e) => {
              console.error("Failed to send user status notification:", e);
            });
          }).catch((e) => {
            console.error("Failed to load notifications module:", e);
          });
        }
      }

      return { success: true };
    }),

  // Update administrator notes/remarks for a user
  updateAdminNotes: permissionProcedure("users.edit")
    .input(
      z.object({
        userId: z.number(),
        notes: z.string(),
        notesRequiredType: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      await db
        .update(users)
        .set({ 
          adminNotes: input.notes,
          notesRequiredType: input.notesRequiredType || null,
        })
        .where(eq(users.id, input.userId));

      // Fetch user to send notifications
      const [updatedUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);

      if (updatedUser && updatedUser.status === "pending") {
        const notifTitle = "ملاحظات جديدة على طلب التسجيل الخاص بك";
        const notifMessage = `مرحباً ${updatedUser.name}، تمت إضافة ملاحظات جديدة على طلب التسجيل الخاص بك: ${input.notes}. يرجى تسجيل الدخول وتحديث البيانات المطلوبة.`;
        import("./notifications").then(({ createNotification }) => {
          createNotification({
            userId: updatedUser.id,
            type: "system",
            title: notifTitle,
            message: notifMessage,
            relatedType: "user",
            relatedId: updatedUser.id,
            triggerId: "beneficiary_registration_notes",
          }).catch((e) => {
            console.error("Failed to send admin notes notification:", e);
          });
        }).catch((e) => {
          console.error("Failed to load notifications module:", e);
        });
      }

      return { success: true };
    }),

  // Service requester submits document in response to notes
  submitNotesResponse: protectedProcedure
    .input(
      z.object({
        remarksDocument: z.string(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      const updateData: any = {
        status: "pending",
        adminNotes: null, // Clear the notes
      };

      const isSuspended = ctx.user.status === "suspended";
      if (ctx.user.status === "suspended") {
        updateData.rejectionResponse = input.remarksDocument;
      } else {
        updateData.remarksDocument = input.remarksDocument;
      }

      await db
        .update(users)
        .set(updateData)
        .where(eq(users.id, ctx.user.id));

      try {
        const { notifyNotesResponseSubmitted } = await import("./notifications");
        await notifyNotesResponseSubmitted(ctx.user.id, isSuspended);
      } catch (err) {
        console.error("Failed to send notes response notification:", err);
      }

      return { success: true };
    }),

  // Update user basic info (including role and status)
  update: permissionProcedure("users.edit")
    .input(
      z.object({
        id: z.number(),
        name: z.string().min(2, "الاسم يجب أن يكون حرفين على الأقل").max(60, "الاسم يجب ألا يتجاوز 60 حرف").optional(),
        email: z.string().email().optional(),
        phone: z.string().optional(),
        role: z.string().optional(),
        status: z.enum(["active", "pending", "suspended", "blocked"]).optional(),
        department: z.string().optional(),
        position: z.string().optional(),
        city: z.string().optional().nullable(),
        nationalId: z.string().optional().nullable(),
        requesterType: z.string().optional().nullable(),
        createdAt: z.string().or(z.date()).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      // التحقق لمنع تغيير دور أو حالة حساب المدير العام
      const [targetUser] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
      if (targetUser && targetUser.role === 'super_admin') {
        if (input.role && input.role !== 'super_admin') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "لا يمكن تغيير دور المدير العام"
          });
        }
        if (input.status && input.status !== 'active') {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "لا يمكن إيقاف حساب المدير العام"
          });
        }
      }

      // التحقق من صلاحية تعديل الدور إذا تم تغييره
      if (input.role && targetUser && input.role !== targetUser.role) {
        const { checkPermission } = await import("../permissions");
        const canCustomize = (await checkPermission(ctx.user.id, "users.customize")) ||
                             (await checkPermission(ctx.user.id, "staff_users.customize")) ||
                             ["super_admin", "system_admin"].includes(ctx.user.role);
        if (!canCustomize) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "ليس لديك صلاحية تعديل الدور الوظيفي للمستخدم (تتطلب صلاحية تخصيص الصلاحيات)"
          });
        }
      }

      // التحقق من صلاحية تعديل حالة الحساب إذا تم تغييرها
      if (input.status && targetUser && input.status !== targetUser.status) {
        const { checkPermission } = await import("../permissions");
        const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);

        if (input.status === "suspended" || input.status === "blocked") {
          const canSuspend = isAdmin ||
            (await checkPermission(ctx.user.id, "users.suspend")) ||
            (await checkPermission(ctx.user.id, "staff_users.suspend"));
          if (!canSuspend) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "غير مصرح لك بإيقاف الحساب (تتطلب صلاحية إيقاف الحساب)"
            });
          }
        } else if (input.status === "active") {
          const canActivate = isAdmin ||
            (await checkPermission(ctx.user.id, "users.activate")) ||
            (await checkPermission(ctx.user.id, "staff_users.activate"));
          if (!canActivate) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "غير مصرح لك بتنشيط الحساب (تتطلب صلاحية تنشيط الحساب)"
            });
          }
        }
      }

      const isTargetStaff = targetUser?.role !== "service_requester";

      // التحقق من عدم استخدام البريد الإلكتروني من قِبل مستخدم آخر في نفس الفئة
      if (input.email) {
        const [existingUser] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(
            eq(users.email, input.email),
            ne(users.id, input.id),
            isTargetStaff ? ne(users.role, "service_requester") : eq(users.role, "service_requester"),
            isNull(users.deletedAt)
          ))
          .limit(1);
        if (existingUser) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "هذا البريد الإلكتروني مستخدم سابقاً"
          });
        }
      }

      // التحقق من عدم استخدام رقم الجوال من قِبل مستخدم آخر في نفس الفئة
      if (input.phone && input.phone.trim() !== "") {
        const [existingUserByPhone] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(
            eq(users.phone, input.phone),
            ne(users.id, input.id),
            isTargetStaff ? ne(users.role, "service_requester") : eq(users.role, "service_requester"),
            isNull(users.deletedAt)
          ))
          .limit(1);
        if (existingUserByPhone) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "رقم الجوال هذا مستخدم سابقاً"
          });
        }
      }

      // التحقق لمنع تعديل حساب ليكون مديراً تنفيذياً إذا كان يوجد مدير تنفيذي آخر بالفعل
      if (input.role === "general_manager" || input.role === "executive_director") {
        const [existingGM] = await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(
            and(
              inArray(users.role, ["general_manager" as any, "executive_director" as any]),
              ne(users.id, input.id)
            )
          )
          .limit(1);
        if (existingGM) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `يوجد مدير تنفيذي بالفعل في المنظومة (${existingGM.name})، لا يمكن تعديل دور هذا المستخدم لمدير تنفيذي`,
          });
        }
      }

      const { id, department, position, ...updateData } = input;
      const parsedUpdateData: any = { ...updateData };
      if (updateData.createdAt) {
        parsedUpdateData.createdAt = new Date(updateData.createdAt);
      }
      await db.update(users).set(parsedUpdateData).where(eq(users.id, id));

      // تحديث بيانات الموظف إذا وُجدت
      if (department !== undefined || position !== undefined) {
        const [emp] = await db.select().from(employees).where(eq(employees.userId, id)).limit(1);
        if (emp) {
          await db.update(employees).set({
            ...(department !== undefined ? { department } : {}),
            ...(position !== undefined ? { position } : {}),
          }).where(eq(employees.userId, id));
        } else {
          await db.insert(employees).values({
            userId: id,
            department: department || null,
            position: position || null,
          });
        }
      }

      return { success: true };
    }),

  // Update user role
  updateRole: permissionProcedure(["users.customize", "staff_users.customize"])
    .input(
      z.object({
        userId: z.number(),
        role: z.string(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      // التحقق لمنع تغيير دور المدير العام
      const [targetUser] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (targetUser && targetUser.role === 'super_admin' && input.role !== 'super_admin') {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "لا يمكن تغيير دور المدير العام"
        });
      }

      // التحقق لمنع تعيين دور مدير تنفيذي إذا كان يوجد مدير تنفيذي آخر بالفعل
      if (input.role === "general_manager" || input.role === "executive_director") {
        const [existingGM] = await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(
            and(
              inArray(users.role, ["general_manager" as any, "executive_director" as any]),
              ne(users.id, input.userId)
            )
          )
          .limit(1);
        if (existingGM) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `يوجد مدير تنفيذي بالفعل في المنظومة (${existingGM.name})، لا يمكن تعيين أكثر من مدير تنفيذي واحد`,
          });
        }
      }

      await db.update(users).set({ role: input.role as any }).where(eq(users.id, input.userId));

      if (input.role && input.role.trim() !== "") {
        const [existingAssignment] = await db.select()
          .from(userRoleAssignments)
          .where(and(eq(userRoleAssignments.userId, input.userId), eq(userRoleAssignments.roleId, input.role)))
          .limit(1);
        if (!existingAssignment) {
          await db.insert(userRoleAssignments).values({
            userId: input.userId,
            roleId: input.role,
            assignedBy: ctx.user.id,
          }).catch(() => {});
        }
      }
      return { success: true };
    }),

  // Delete user
  delete: permissionProcedure(["users.delete", "requester_accounts.delete"])
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      if (input.id === ctx.user.id) {
        throw new TRPCError({ 
          code: "FORBIDDEN", 
          message: "لا يمكنك حذف حسابك الخاص" 
        });
      }

      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      // التحقق لمنع حذف حساب المدير العام
      const [targetUser] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
      if (targetUser && targetUser.role === 'super_admin') {
        throw new TRPCError({ 
          code: "FORBIDDEN", 
          message: "لا يمكن حذف حساب المدير العام" 
        });
      }

      if (targetUser && targetUser.role === "service_requester") {
        const { checkPermission } = await import("../permissions");
        const canDeleteRequester = await checkPermission(ctx.user.id, "requester_accounts.delete");
        if (!canDeleteRequester) {
          throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية حذف المستفيد" });
        }
      }

      // مسح التعيينات والسجلات المرتبطة لتجنب أي تعارض
      await db.delete(userRoleAssignments).where(eq(userRoleAssignments.userId, input.id)).catch(() => {});
      await db.update(mosques).set({ registeredBy: null }).where(eq(mosques.registeredBy, input.id)).catch(() => {});
      await db.update(mosqueRequests).set({ userId: null }).where(eq(mosqueRequests.userId, input.id)).catch(() => {});
      
      // تنفيذ الحذف النهائي (Hard Delete)
      // بفضل قيود SET NULL في قاعدة البيانات، سيتم تصفير حقول المستخدم في السجلات المرتبطة تلقائياً
      await db.delete(users).where(eq(users.id, input.id));
      
      return { success: true };
    }),

  // Get staff users (employees only, excluding service requesters)
  getStaffUsers: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new Error("Database connection failed");
    const staffUsers = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        role: sql<string>`coalesce(${userRoleAssignments.roleId}, ${users.role})`,
        status: users.status,
        receiveBeneficiaryNotifications: users.receiveBeneficiaryNotifications,
        receiveRequestNotifications: users.receiveRequestNotifications,
        receiveFinancialAndContractNotifications: users.receiveFinancialAndContractNotifications,
        receiveBeneficiaryEmail: users.receiveBeneficiaryEmail,
        receiveRequestEmail: users.receiveRequestEmail,
        receiveFinancialEmail: users.receiveFinancialEmail,
        receiveBeneficiaryWhatsapp: users.receiveBeneficiaryWhatsapp,
        receiveRequestWhatsapp: users.receiveRequestWhatsapp,
        receiveFinancialWhatsapp: users.receiveFinancialWhatsapp,
        receiveBeneficiarySms: users.receiveBeneficiarySms,
        receiveRequestSms: users.receiveRequestSms,
        receiveFinancialSms: users.receiveFinancialSms,
      })
      .from(users)
      .leftJoin(userRoleAssignments, eq(users.id, userRoleAssignments.userId))
      .where(eq(users.status, "active"));
    const filteredStaff = staffUsers.filter(user => user.role !== "service_requester" && user.role !== "imam" && user.role !== "muezzin");
    const { calculateUserPermissions } = await import("../permissions");
    const enrichedStaff = [];
    for (const user of filteredStaff) {
      const perms = await calculateUserPermissions(user.id);
      enrichedStaff.push({
        ...user,
        permissions: perms
      });
    }
    return enrichedStaff;
  }),

  // تحديث حالة استقبال إشعارات المستفيدين لمستخدم
  updateReceiveBeneficiaryNotifications: permissionProcedure(["staff_notifications.edit", "staff_notifications.by_person"])
    .input(z.object({
      userId: z.number(),
      enabled: z.boolean(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      await db
        .update(users)
        .set({ receiveBeneficiaryNotifications: input.enabled })
        .where(eq(users.id, input.userId));

      return { success: true };
    }),

  // تحديث حالة استقبال إشعارات الطلبات لمستخدم
  updateReceiveRequestNotifications: permissionProcedure(["staff_notifications.edit", "staff_notifications.by_person"])
    .input(z.object({
      userId: z.number(),
      enabled: z.boolean(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      await db
        .update(users)
        .set({ receiveRequestNotifications: input.enabled })
        .where(eq(users.id, input.userId));

      return { success: true };
    }),

  // تحديث حالة استقبال إشعارات المالية والعقود لمستخدم
  updateReceiveFinancialAndContractNotifications: permissionProcedure(["staff_notifications.edit", "staff_notifications.by_person"])
    .input(z.object({
      userId: z.number(),
      enabled: z.boolean(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      await db
        .update(users)
        .set({ receiveFinancialAndContractNotifications: input.enabled })
        .where(eq(users.id, input.userId));

      return { success: true };
    }),

  updateUserChannelSetting: permissionProcedure(["staff_notifications.edit", "staff_notifications.by_person"])
    .input(z.object({
      userId: z.number(),
      category: z.enum(['beneficiary', 'request', 'financial']),
      channel: z.enum(['in_app', 'whatsapp', 'sms', 'email']),
      enabled: z.boolean(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database connection failed");

      const fieldMap = {
        beneficiary: {
          in_app: "receiveBeneficiaryNotifications",
          email: "receiveBeneficiaryEmail",
          whatsapp: "receiveBeneficiaryWhatsapp",
          sms: "receiveBeneficiarySms"
        },
        request: {
          in_app: "receiveRequestNotifications",
          email: "receiveRequestEmail",
          whatsapp: "receiveRequestWhatsapp",
          sms: "receiveRequestSms"
        },
        financial: {
          in_app: "receiveFinancialAndContractNotifications",
          email: "receiveFinancialEmail",
          whatsapp: "receiveFinancialWhatsapp",
          sms: "receiveFinancialSms"
        }
      } as const;

      const field = fieldMap[input.category][input.channel];

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await db
            .update(users)
            .set({ [field]: input.enabled })
            .where(eq(users.id, input.userId));
          break;
        } catch (err: any) {
          const isLockError =
            err?.code === "ER_LOCK_DEADLOCK" ||
            err?.errno === 1213 ||
            err?.code === "ER_LOCK_WAIT_TIMEOUT" ||
            err?.errno === 1205 ||
            (typeof err?.message === "string" && (err.message.includes("Deadlock") || err.message.includes("Lock wait timeout")));
          if (isLockError && attempt < 3) {
            await new Promise(res => setTimeout(res, 50 * attempt + Math.floor(Math.random() * 30)));
            continue;
          }
          throw err;
        }
      }

      return { success: true };
    }),
});
