import "dotenv/config";
import { pbkdf2Sync, randomBytes } from "crypto";
import mysql from "mysql2/promise";

const DEMO_SEASON_TITLE = "موسم تجريبي — الاعتماد الجزئي وأوامر العمل والإغلاق والصرف";
const DEMO_HIJRI_YEAR = 1449;
const DEMO_REQUESTER_EMAIL = "mawasim.demo@tamam.test";
const DEMO_REQUESTER_PHONE = "0559998877";
const DEMO_REQUESTER_PASSWORD = "12345678";
const DEMO_REQUESTER_NAME = "إمام تجريبي - برنامج مواسم";

function generatePasswordHash(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = pbkdf2Sync(password, salt, 1000, 64, "sha512").toString("hex");
  return `${salt}:${hash}`;
}

async function ensureDemoRequester(conn) {
  const [existing] = await conn.query(
    "SELECT id, name, phone, email FROM users WHERE email = ? LIMIT 1",
    [DEMO_REQUESTER_EMAIL],
  );
  const passwordHash = generatePasswordHash(DEMO_REQUESTER_PASSWORD);
  if (existing.length > 0) {
    const id = existing[0].id;
    await conn.query(
      "UPDATE users SET name = ?, phone = ?, passwordHash = ?, role = 'service_requester', requesterType = 'imam', city = 'أبها', status = 'active', deletedAt = NULL WHERE id = ?",
      [DEMO_REQUESTER_NAME, DEMO_REQUESTER_PHONE, passwordHash, id],
    );
    return { id, name: DEMO_REQUESTER_NAME, phone: DEMO_REQUESTER_PHONE, email: DEMO_REQUESTER_EMAIL };
  }
  const [res] = await conn.query(
    `INSERT INTO users (email, name, phone, passwordHash, role, requesterType, city, nationalId, status)
     VALUES (?, ?, ?, ?, 'service_requester', 'imam', 'أبها', '1099887766', 'active')`,
    [DEMO_REQUESTER_EMAIL, DEMO_REQUESTER_NAME, DEMO_REQUESTER_PHONE, passwordHash],
  );
  return { id: res.insertId, name: DEMO_REQUESTER_NAME, phone: DEMO_REQUESTER_PHONE, email: DEMO_REQUESTER_EMAIL };
}

async function ensureColumns(conn) {
  const [cols] = await conn.query("SHOW COLUMNS FROM mawasim_requests");
  const names = new Set(cols.map(c => c.Field));
  if (!names.has("extraServices")) {
    await conn.query("ALTER TABLE mawasim_requests ADD COLUMN extraServices JSON NULL AFTER requested");
  }
  if (!names.has("serviceApprovals")) {
    await conn.query("ALTER TABLE mawasim_requests ADD COLUMN serviceApprovals JSON NULL AFTER approved");
  }
  if (!names.has("workOrders")) {
    await conn.query("ALTER TABLE mawasim_requests ADD COLUMN workOrders JSON NULL AFTER assignedTo");
  }
}

async function generateNextNumber(conn, table, column, prefix) {
  const [rows] = await conn.query(
    `SELECT ${column} AS num FROM ${table} WHERE ${column} LIKE ? ORDER BY ${column} DESC LIMIT 1`,
    [`${prefix}%`],
  );
  let seq = 1;
  if (rows.length > 0 && rows[0].num) {
    const parts = String(rows[0].num).split("-");
    const parsed = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(parsed)) seq = parsed + 1;
  }
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

async function main() {
  const conn = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    await ensureColumns(conn);

    // جلب موظفين وموردين ومساجد موجودة، وإنشاء حساب طالب خدمة تجريبي مستقل
    const [employees] = await conn.query(
      "SELECT id, name FROM users WHERE status = 'active' AND deletedAt IS NULL AND role != 'service_requester' ORDER BY id ASC LIMIT 10",
    );
    const requester = await ensureDemoRequester(conn);
    console.log(`👤 حساب طالب الخدمة التجريبي: #${requester.id} — ${requester.name} (${requester.email} / كلمة المرور: ${DEMO_REQUESTER_PASSWORD})`);
    const [mosques] = await conn.query(
      "SELECT id, name, city, district, address, capacity FROM mosques ORDER BY id ASC LIMIT 15",
    );
    const [suppliers] = await conn.query(
      "SELECT id, name, bankName, iban, bankAccountName FROM suppliers ORDER BY id ASC LIMIT 15",
    );

    const adminUser = employees[0] || { id: 1, name: "مدير النظام" };
    const managerUser = employees.find(e => e.name?.includes("تركي")) || employees[1] || adminUser;
    const secondEmp = employees.find(e => e.id !== adminUser.id && e.id !== managerUser.id) || adminUser;

    const pickMosque = idx =>
      mosques[idx] || {
        id: null,
        name: `مسجد تجريبي رقم ${idx + 1}`,
        city: "أبها",
        district: "حي النزهة",
        address: "طريق الملك عبدالعزيز",
        capacity: 250,
      };

    const contractor1 = suppliers.find(s => s.name?.includes("الزهراني")) || suppliers[0] || { id: null, name: "مؤسسة النظافة الحديثة للمقاولات", bankName: "مصرف الراجحي", iban: "SA4420000001234567890123", bankAccountName: "مؤسسة النظافة الحديثة للمقاولات" };
    const contractor2 = suppliers.find(s => s.name?.includes("رست")) || suppliers[1] || contractor1;
    const contractor3 = suppliers.find(s => s.name?.includes("اطوار")) || suppliers[2] || contractor1;

    // 1. إنشاء أو إعادة تهيئة الموسم التجريبي
    const settings = {
      services: {
        carpet: { enabled: true, capacity: 500_000, perMosqueLimit: 50_000, budgetHalalas: 50_000_000, unitPriceHalalas: 1000 }, // 10 ريال / م²
        water: { enabled: true, capacity: 2000, perMosqueLimit: 100, budgetHalalas: 4_000_000, unitPriceHalalas: 2000 }, // 20 ريال / كرتون
        maintenance: { enabled: true, capacity: 30, perMosqueLimit: 0, budgetHalalas: 4_500_000, unitPriceHalalas: 150_000 }, // 1500 ريال / مسجد
        audio: { enabled: true, capacity: 30, perMosqueLimit: 1, budgetHalalas: 2_400_000, unitPriceHalalas: 80_000 }, // 800 ريال / مسجد
        fragrance: { enabled: true, capacity: 40, perMosqueLimit: 1, budgetHalalas: 1_800_000, unitPriceHalalas: 45_000 }, // 450 ريال / مسجد
      },
      largeMosqueWorshippers: 300,
      largeMosqueWaterLimit: 150,
    };

    const [existingSeasons] = await conn.query(
      "SELECT id FROM mawasim_seasons WHERE title = ? LIMIT 1",
      [DEMO_SEASON_TITLE],
    );

    let seasonId;
    if (existingSeasons.length > 0) {
      seasonId = existingSeasons[0].id;
      await conn.query(
        "UPDATE mawasim_seasons SET hijriYear = ?, managerId = ?, isOpen = 1, settings = ? WHERE id = ?",
        [DEMO_HIJRI_YEAR, managerUser.id, JSON.stringify(settings), seasonId],
      );
      // حذف أوامر وطلبات الصرف التجريبية المرتبطة بالطلبات السابقة قبل إعادة الحقن
      const [oldReqs] = await conn.query("SELECT workOrders FROM mawasim_requests WHERE seasonId = ?", [seasonId]);
      for (const row of oldReqs) {
        const orders = typeof row.workOrders === "string" ? JSON.parse(row.workOrders) : row.workOrders;
        if (!Array.isArray(orders)) continue;
        for (const wo of orders) {
          if (wo?.closure?.disbursementOrderId) {
            await conn.query("DELETE FROM disbursement_orders WHERE id = ?", [wo.closure.disbursementOrderId]);
          }
          if (wo?.closure?.disbursementRequestId) {
            await conn.query("DELETE FROM disbursement_requests WHERE id = ?", [wo.closure.disbursementRequestId]);
          }
        }
      }
      // حذف الطلبات التجريبية السابقة في نفس الموسم لإعادة حقنها بنظافة
      await conn.query("DELETE FROM mawasim_requests WHERE seasonId = ?", [seasonId]);
      console.log(`♻️ تم تحديث وإعادة تهيئة الموسم التجريبي رقم #${seasonId}`);
    } else {
      const [res] = await conn.query(
        "INSERT INTO mawasim_seasons (hijriYear, title, managerId, isOpen, settings) VALUES (?, ?, ?, 1, ?)",
        [DEMO_HIJRI_YEAR, DEMO_SEASON_TITLE, managerUser.id, JSON.stringify(settings)],
      );
      seasonId = res.insertId;
      console.log(`✅ تم إنشاء الموسم التجريبي رقم #${seasonId}: ${DEMO_SEASON_TITLE}`);
    }

    const nowIso = new Date().toISOString();
    const todayDate = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

    // =========================================================================
    // الحالة 1: قيد المراجعة (جاهز لتجربة الاعتماد الجزئي بدون تاريخ)
    // =========================================================================
    const m1 = pickMosque(1);
    const [r1] = await conn.query(
      `INSERT INTO mawasim_requests
        (seasonId, mosqueId, applicantId, submittedBy, mosqueName, snapshot, contact, requested, status, specialRequest)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?)`,
      [
        seasonId,
        m1.id,
        requester.id,
        adminUser.id,
        `[تجربة 1 - اعتماد جزئي] ${m1.name.trim()}`,
        JSON.stringify({
          city: m1.city || "أبها",
          district: m1.district || "الصحافة",
          address: m1.address || "طريق الملك فهد",
          worshippers: m1.capacity || 220,
          men: { lengthCm: 1500, widthCm: 2000 }, // 300 م²
          women: null,
        }),
        JSON.stringify({ name: requester.name, phone: requester.phone || "0551112233", email: requester.email }),
        JSON.stringify({ carpet: 30_000, water: 50, maintenance: 1, fragrance: 1 }),
        "يرجى اعتماد الغسيل أولاً وتأجيل التعطير لحين توفر الدعم (لتجربة التجزئة)",
      ],
    );

    // =========================================================================
    // الحالة 2: معتمد جزئياً (جاهز لتجربة استكمال الاعتماد + تفكيك أوامر العمل)
    // =========================================================================
    const m2 = pickMosque(2);
    const [r2] = await conn.query(
      `INSERT INTO mawasim_requests
        (seasonId, mosqueId, applicantId, submittedBy, mosqueName, snapshot, contact, requested, status, approved, serviceApprovals, reviewNote, reviewedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?)`,
      [
        seasonId,
        m2.id,
        requester.id,
        adminUser.id,
        `[تجربة 2 - معتمد جزئياً وجاهز للجدولة] ${m2.name.trim()}`,
        JSON.stringify({
          city: m2.city || "أبها",
          district: m2.district || "الروابي",
          address: m2.address || "مدينة سلطان",
          worshippers: m2.capacity || 180,
          men: { lengthCm: 1200, widthCm: 1500 }, // 180 م²
          women: { lengthCm: 600, widthCm: 1000 }, // 60 م² -> المجموع 240 م²
        }),
        JSON.stringify({ name: requester.name, phone: requester.phone || "0552223344", email: requester.email }),
        JSON.stringify({ carpet: 24_000, maintenance: 1, audio: 1, fragrance: 1 }),
        JSON.stringify({ carpet: 24_000, maintenance: 1 }),
        JSON.stringify({
          services: {
            carpet: { status: "approved", approvedAmount: 24_000, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
            maintenance: { status: "approved", approvedAmount: 1, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
            audio: { status: "pending" },
            fragrance: { status: "pending" },
          },
          extraServices: {},
        }),
        "تم اعتماد غسيل الفرش وصيانة دورات المياه الآن، وتأجيل الصوتيات والتعطير لحين وصول الدعم.",
        adminUser.id,
      ],
    );

    // =========================================================================
    // الحالة 3: مجدول بأمري عمل مفكّكين (جاهز للطباعة + رفع تقرير الإغلاق الفعلي)
    // =========================================================================
    const m3 = pickMosque(6);
    const [r3] = await conn.query(
      `INSERT INTO mawasim_requests
        (seasonId, mosqueId, applicantId, submittedBy, mosqueName, snapshot, contact, requested, status, approved, serviceApprovals, reviewNote, reviewedBy, scheduledFor, assignedTo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?)`,
      [
        seasonId,
        m3.id,
        requester.id,
        adminUser.id,
        `[تجربة 3 - أوامر عمل مفككة جاهزة للإغلاق] ${m3.name.trim()}`,
        JSON.stringify({
          city: m3.city || "أبها",
          district: m3.district || "حي السلام",
          address: m3.address || "شارع السلام",
          worshippers: m3.capacity || 300,
          men: { lengthCm: 1500, widthCm: 2000 }, // 300 م²
          women: null,
        }),
        JSON.stringify({ name: requester.name, phone: requester.phone || "0553334455", email: requester.email }),
        JSON.stringify({ carpet: 30_000, water: 40, audio: 1 }),
        JSON.stringify({ carpet: 30_000, water: 40, audio: 1 }),
        JSON.stringify({
          services: {
            carpet: { status: "approved", approvedAmount: 30_000, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
            water: { status: "approved", approvedAmount: 40, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
            audio: { status: "approved", approvedAmount: 1, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
          },
          extraServices: {},
        }),
        "تم اعتماد جميع الخدمات وتفكيكها إلى أمري عمل منفصلين.",
        adminUser.id,
        "2026-12-20",
        managerUser.id,
      ],
    );
    const r3Id = r3.insertId;
    const r3WorkOrders = [
      {
        id: `wo_${r3Id}_1`,
        orderNumber: `WO-${r3Id}-01`,
        services: ["carpet"],
        extraServiceIds: [],
        scheduledFor: "2026-12-20",
        timeSlot: "morning_early",
        customTimeFrom: null,
        customTimeTo: null,
        assignedTo: managerUser.id,
        assigneeName: managerUser.name,
        supplierId: contractor3.id,
        contractorName: contractor3.name.trim(),
        notes: "أمر عمل مستقل لغسيل الفرش — التواصل مع الإمام قبل الحضور بنصف ساعة.",
        status: "scheduled",
        createdAt: nowIso,
        createdBy: adminUser.id,
        closure: null,
      },
      {
        id: `wo_${r3Id}_2`,
        orderNumber: `WO-${r3Id}-02`,
        services: ["water", "audio"],
        extraServiceIds: [],
        scheduledFor: "2026-12-21",
        timeSlot: "afternoon",
        customTimeFrom: null,
        customTimeTo: null,
        assignedTo: secondEmp.id,
        assigneeName: secondEmp.name,
        supplierId: contractor2.id,
        contractorName: contractor2.name.trim(),
        notes: "أمر عمل مجمّع لتوريد السقيا وفحص وضبط الصوتيات.",
        status: "scheduled",
        createdAt: nowIso,
        createdBy: adminUser.id,
        closure: null,
      },
    ];
    await conn.query("UPDATE mawasim_requests SET workOrders = ? WHERE id = ?", [JSON.stringify(r3WorkOrders), r3Id]);

    // =========================================================================
    // الحالة 4: تقرير إغلاق مكتمل وجاهز فوراً لإصدار أمر صرف مالي
    // =========================================================================
    const m4 = pickMosque(5);
    const [r4] = await conn.query(
      `INSERT INTO mawasim_requests
        (seasonId, mosqueId, applicantId, submittedBy, mosqueName, snapshot, contact, requested, status, approved, serviceApprovals, reviewNote, reviewedBy, scheduledFor, assignedTo, execution, executedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        seasonId,
        m4.id,
        requester.id,
        adminUser.id,
        `[تجربة 4 - إغلاق جاهز لإصدار أمر صرف] ${m4.name.trim()}`,
        JSON.stringify({
          city: m4.city || "خميس مشيط",
          district: m4.district || "العزيزية",
          address: m4.address || "حي العزيزية",
          worshippers: m4.capacity || 260,
          men: { lengthCm: 1500, widthCm: 2000 }, // المعتمد 300 م²
          women: null,
        }),
        JSON.stringify({ name: requester.name, phone: requester.phone || "0554445566", email: requester.email }),
        JSON.stringify({ carpet: 30_000, fragrance: 1 }),
        JSON.stringify({ carpet: 30_000, fragrance: 1 }),
        JSON.stringify({
          services: {
            carpet: { status: "approved", approvedAmount: 30_000, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
            fragrance: { status: "approved", approvedAmount: 1, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
          },
          extraServices: {},
        }),
        "تم تنفيذ غسيل الفرش بمساحة فعلية 250 م² بدلاً من 300 م² وبانتظار إصدار أمر الصرف.",
        adminUser.id,
        "2026-12-19",
        managerUser.id,
        JSON.stringify({
          men: { lengthCm: 1250, widthCm: 2000 },
          women: null,
          performed: { carpet: 25_000 },
          notes: "الكمية الفعلية المغسولة 250 م² بحضور الإمام.",
        }),
        managerUser.id,
      ],
    );
    const r4Id = r4.insertId;
    const r4WorkOrders = [
      {
        id: `wo_${r4Id}_1`,
        orderNumber: `WO-${r4Id}-01`,
        services: ["carpet"],
        extraServiceIds: [],
        scheduledFor: "2026-12-18",
        timeSlot: "morning_late",
        customTimeFrom: null,
        customTimeTo: null,
        assignedTo: managerUser.id,
        assigneeName: managerUser.name,
        supplierId: contractor1.id,
        contractorName: contractor1.name.trim(),
        notes: "تم غسيل السجاد بالكامل.",
        status: "completed",
        createdAt: nowIso,
        createdBy: adminUser.id,
        closure: {
          closedAt: todayDate,
          closedBy: managerUser.id,
          closedByName: managerUser.name,
          men: { lengthCm: 1250, widthCm: 2000 },
          women: null,
          items: [
            {
              id: "std_carpet",
              kind: "standard",
              service: "carpet",
              label: "غسيل الفرش",
              unit: "م²",
              approvedQuantity: 300,
              actualQuantity: 250,
              delivered: true,
              defaultUnitPriceSar: 10,
              unitPriceSar: 10,
              actualAmountSar: 2500,
              notes: "القياس الفعلي على أرض الواقع طلع 250 م² بدلاً من 300 م²",
            },
          ],
          totalAmountSar: 2500,
          notes: "تم التسليم بحضور إمام المسجد وجاهز لإصدار أمر الصرف للمقاول.",
          attachmentUrl: null,
          disbursementOrderId: null,
          disbursementOrderNumber: null,
          disbursementRequestId: null,
          disbursementCreatedAt: null,
        },
      },
      {
        id: `wo_${r4Id}_2`,
        orderNumber: `WO-${r4Id}-02`,
        services: ["fragrance"],
        extraServiceIds: [],
        scheduledFor: "2026-12-19",
        timeSlot: "custom",
        customTimeFrom: "16:30",
        customTimeTo: "18:30",
        assignedTo: secondEmp.id,
        assigneeName: secondEmp.name,
        supplierId: contractor2.id,
        contractorName: contractor2.name.trim(),
        notes: "توريد وتسليم أجهزة ومعطرات المسجد (فترة مخصصة).",
        status: "scheduled",
        createdAt: nowIso,
        createdBy: adminUser.id,
        closure: null,
      },
    ];
    await conn.query("UPDATE mawasim_requests SET workOrders = ? WHERE id = ?", [JSON.stringify(r4WorkOrders), r4Id]);

    // =========================================================================
    // الحالة 5: دورة كاملة منتهية ومغلقة مع أمر صرف مالي حقيقي صادر ومربوط
    // =========================================================================
    const m5 = pickMosque(7);
    const [r5] = await conn.query(
      `INSERT INTO mawasim_requests
        (seasonId, mosqueId, applicantId, submittedBy, mosqueName, snapshot, contact, requested, status, approved, serviceApprovals, reviewNote, reviewedBy, scheduledFor, assignedTo, execution, executedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        seasonId,
        m5.id,
        requester.id,
        adminUser.id,
        `[تجربة 5 - دورة كاملة بأمر صرف صادر] ${m5.name.trim()}`,
        JSON.stringify({
          city: m5.city || "خميس مشيط",
          district: m5.district || "المعمورة",
          address: m5.address || "حي المعمورة",
          worshippers: m5.capacity || 200,
          men: { lengthCm: 1000, widthCm: 2000 }, // 200 م²
          women: null,
        }),
        JSON.stringify({ name: requester.name, phone: requester.phone || "0555556677", email: requester.email }),
        JSON.stringify({ carpet: 20_000, audio: 1 }),
        JSON.stringify({ carpet: 20_000, audio: 1 }),
        JSON.stringify({
          services: {
            carpet: { status: "approved", approvedAmount: 20_000, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
            audio: { status: "approved", approvedAmount: 1, approvedAt: nowIso, approvedBy: adminUser.id, approvedByName: adminUser.name },
          },
          extraServices: {},
        }),
        "تم تنفيذ وإغلاق جميع الأعمال وإصدار أمر الصرف المالي للمقاول.",
        adminUser.id,
        "2026-12-15",
        managerUser.id,
        JSON.stringify({
          men: { lengthCm: 1075, widthCm: 2000 },
          women: null,
          performed: { carpet: 21_500, audio: 1 },
          notes: "الكمية الفعلية للغسيل 215 م² + ضبط الصوتيات 950 ريال.",
        }),
        managerUser.id,
      ],
    );
    const r5Id = r5.insertId;
    const wo5Id = `wo_${r5Id}_1`;
    const wo5Number = `WO-${r5Id}-01`;

    // إنشاء أمر صرف مالي حقيقي مرتبط بتقرير الإغلاق للحالة 5
    const year = new Date().getFullYear();
    const drNumber = await generateNextNumber(conn, "disbursement_requests", "requestNumber", `DRD-${year}-`);
    const doNumber = await generateNextNumber(conn, "disbursement_orders", "orderNumber", `DO-${year}-`);
    const desc5 = `صرف مستحقات تنفيذ أعمال برنامج مواسم (${DEMO_SEASON_TITLE}) لمسجد ${m5.name.trim()} بموجب تقرير إغلاق أمر العمل ${wo5Number}: غسيل الفرش (الفعلي 215 م² × 10 ريال = 2150 ريال) | ضبط الصوتيات (فعلي 950 ريال)`;
    const items5 = [
      {
        id: "std_carpet",
        itemName: `غسيل الفرش - ${m5.name.trim()}`,
        description: "المعتمد: 200 م² | الفعلي المنفذ: 215 م²",
        quantity: 215,
        unit: "م²",
        unitPrice: 10,
        totalPrice: 2150,
      },
      {
        id: "std_audio",
        itemName: `ضبط الصوتيات - ${m5.name.trim()}`,
        description: "المعتمد: 1 مسجد | الفعلي المنفذ: 1 مسجد (مع استبدال ميكروفون إضافي)",
        quantity: 1,
        unit: "مسجد",
        unitPrice: 950,
        totalPrice: 950,
      },
    ];
    const [drRes] = await conn.query(
      `INSERT INTO disbursement_requests
        (requestNumber, projectId, title, description, amount, adminFees, paymentType, dateMiladi, attachmentsJson, status, requestedBy, isDirect)
       VALUES (?, NULL, ?, ?, '3100.00', '0.00', 'final', ?, ?, 'approved', ?, 1)`,
      [
        drNumber,
        `أمر صرف برنامج مواسم - ${m5.name.trim()} (${wo5Number})`,
        desc5,
        todayDate,
        JSON.stringify([
          {
            name: "linked_request_info",
            type: "application/json",
            url: JSON.stringify({
              sourceType: "mawasim",
              mawasimSeasonId: seasonId,
              mawasimSeasonTitle: DEMO_SEASON_TITLE,
              mawasimRequestId: r5Id,
              mawasimWorkOrderId: wo5Id,
              workOrderNumber: wo5Number,
              mainProjectName: "برنامج مواسم",
              customProjectName: `${DEMO_SEASON_TITLE} - ${m5.name.trim()}`,
              requiredWorksDesc: desc5,
            }),
          },
        ]),
        adminUser.id,
      ],
    );
    const [doRes] = await conn.query(
      `INSERT INTO disbursement_orders
        (orderNumber, disbursementRequestId, amount, beneficiaryName, beneficiaryBank, beneficiaryIban, beneficiaryAccountName, paymentMethod, sourceType, itemsJson, itemsTotal, adminFees, status, createdBy)
       VALUES (?, ?, '3100.00', ?, ?, ?, ?, 'bank_transfer', 'mawasim', ?, '3100.00', '0.00', 'pending', ?)`,
      [
        doNumber,
        drRes.insertId,
        contractor1.name.trim(),
        contractor1.bankName || "مصرف الراجحي",
        contractor1.iban || "SA1810000046069648000104",
        contractor1.bankAccountName || contractor1.name.trim(),
        JSON.stringify(items5),
        adminUser.id,
      ],
    );

    const r5WorkOrders = [
      {
        id: wo5Id,
        orderNumber: wo5Number,
        services: ["carpet", "audio"],
        extraServiceIds: [],
        scheduledFor: "2026-12-15",
        timeSlot: "morning_early",
        customTimeFrom: null,
        customTimeTo: null,
        assignedTo: managerUser.id,
        assigneeName: managerUser.name,
        supplierId: contractor1.id,
        contractorName: contractor1.name.trim(),
        notes: "أمر عمل مجمّع للغسيل وضبط الصوتيات.",
        status: "completed",
        createdAt: nowIso,
        createdBy: adminUser.id,
        closure: {
          closedAt: todayDate,
          closedBy: managerUser.id,
          closedByName: managerUser.name,
          men: { lengthCm: 1075, widthCm: 2000 },
          women: null,
          items: [
            {
              id: "std_carpet",
              kind: "standard",
              service: "carpet",
              label: "غسيل الفرش",
              unit: "م²",
              approvedQuantity: 200,
              actualQuantity: 215,
              delivered: true,
              defaultUnitPriceSar: 10,
              unitPriceSar: 10,
              actualAmountSar: 2150,
              exceededApproved: true,
              excessQuantity: 15,
              notes: "القياس الفعلي طلع 215 م² بدلاً من 200 م²",
            },
            {
              id: "std_audio",
              kind: "standard",
              service: "audio",
              label: "ضبط الصوتيات",
              unit: "مسجد",
              approvedQuantity: 1,
              actualQuantity: 1,
              delivered: true,
              defaultUnitPriceSar: 800,
              unitPriceSar: 950,
              actualAmountSar: 950,
              exceededApproved: false,
              excessQuantity: 0,
              notes: "تم تعديل التكلفة من 800 إلى 950 ريال بسبب استبدال سلك وميكروفون",
            },
          ],
          totalAmountSar: 3100,
          hasQuantityOverrun: true,
          overrunSummary: "غسيل الفرش: المعتمد 200 م² ← الفعلي 215 م² (تجاوز +15 م²)",
          notes: "تم تنفيذ وإغلاق المشروع بالكامل وإصدار أمر الصرف للمقاول.",
          attachmentUrl: null,
          disbursementOrderId: doRes.insertId,
          disbursementOrderNumber: doNumber,
          disbursementRequestId: drRes.insertId,
          disbursementCreatedAt: nowIso,
        },
      },
    ];
    await conn.query("UPDATE mawasim_requests SET workOrders = ? WHERE id = ?", [JSON.stringify(r5WorkOrders), r5Id]);

    console.log("\n🎉 تم حقن جميع حالات التجربة الـ 5 بنجاح في قاعدة البيانات:");
    console.log(`   الموسم: #${seasonId} — ${DEMO_SEASON_TITLE} (${DEMO_HIJRI_YEAR} هـ)`);
    console.log(`   1) طلب #${r1.insertId}: قيد المراجعة (لتجربة الاعتماد الجزئي بدون تاريخ)`);
    console.log(`   2) طلب #${r2.insertId}: معتمد جزئياً (لتجربة استكمال المؤجل + تفكيك أوامر العمل)`);
    console.log(`   3) طلب #${r3Id}: مجدول بأمري عمل مفكّكين (لتجربة الطباعة + رفع تقرير الإغلاق)`);
    console.log(`   4) طلب #${r4Id}: تقرير إغلاق مكتمل بمبلغ 2,500 ريال (جاهز فوراً لإصدار أمر صرف)`);
    console.log(`   5) طلب #${r5Id}: دورة كاملة مغلقة مع أمر صرف صادر رقم ${doNumber} بمبلغ 3,100 ريال`);
  } finally {
    await conn.end();
  }
}

main().catch(err => {
  console.error("❌ فشل حقن البيانات التجريبية:", err);
  process.exit(1);
});
