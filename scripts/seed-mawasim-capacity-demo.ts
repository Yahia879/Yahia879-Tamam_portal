import "dotenv/config";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import mysql, { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { defaultSeasonalSettings, summarizeSeasonalCapacity, type SeasonalQuantities } from "../shared/mawasim";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required.");
const target = new URL(databaseUrl);
if (
  target.protocol !== "mysql:" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
  !/^\/(test_|.*_test$)/.test(target.pathname)
) {
  throw new Error("Use a local MySQL test database.");
}

const limits = { carpet: 10_000, water: 100, maintenance: 1, audio: 1, fragrance: 1 } as const;
const settings = defaultSeasonalSettings();
for (const service of Object.keys(limits) as Array<keyof typeof limits>) {
  settings.services[service].enabled = true;
  settings.services[service].capacity = limits[service];
}

const scenarios: { title: string; requested: SeasonalQuantities; approved: SeasonalQuantities | null }[] = [
  { title: "السعات متاحة مع طلب قيد المراجعة", requested: { water: limits.water }, approved: null },
  { title: "نفاد سقيا الماء فقط", requested: { water: limits.water }, approved: { water: limits.water } },
  { title: "نفاد سعات كل الخدمات", requested: limits, approved: limits },
];

const snapshot = {
  city: "الرياض",
  district: "حي تجريبي",
  address: "شارع تجريبي",
  worshippers: 100,
  men: { lengthCm: 1_000, widthCm: 1_000 },
  women: null,
};
const contact = { name: "مقدم طلب تجريبي", phone: "0500000000" };
const email = "mawasim-capacity-demo@example.test";
const password = randomBytes(15).toString("base64url");
const salt = randomBytes(16).toString("hex");
const passwordHash = `${salt}:${pbkdf2Sync(password, salt, 1_000, 64, "sha512").toString("hex")}`;

const db = await mysql.createConnection(databaseUrl);
try {
  await db.beginTransaction();
  const [existing] = await db.execute<RowDataPacket[]>("SELECT id FROM users WHERE email = ?", [email]);
  if (existing.length) throw new Error(`The demo account ${email} already exists.`);

  const [user] = await db.execute<ResultSetHeader>(
    "INSERT INTO users (email, passwordHash, name, role, status, requesterType) VALUES (?, ?, ?, 'service_requester', 'active', 'imam')",
    [email, passwordHash, "مستفيد تجريبي لمواسم"],
  );
  await db.execute(
    `INSERT INTO mosques
      (name, city, district, address, capacity, menLengthCm, menWidthCm, registeredBy, approvalStatus)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved')`,
    ["مسجد المستفيد التجريبي", snapshot.city, snapshot.district, snapshot.address, snapshot.worshippers,
      snapshot.men.lengthCm, snapshot.men.widthCm, user.insertId],
  );

  const seeded = [];
  for (const { title, requested, approved } of scenarios) {
    const [season] = await db.execute<ResultSetHeader>(
      "INSERT INTO mawasim_seasons (hijriYear, title, isOpen, settings) VALUES (?, ?, true, ?)",
      [1447, `تجربة السعة · ${title}`, JSON.stringify(settings)],
    );
    const status = approved ? "approved" : "submitted";
    await db.execute(
      `INSERT INTO mawasim_requests (seasonId, mosqueName, snapshot, contact, requested, status, approved)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [season.insertId, "مسجد الحجز التجريبي", JSON.stringify(snapshot), JSON.stringify(contact),
        JSON.stringify(requested), status, approved && JSON.stringify(approved)],
    );

    seeded.push({
      id: season.insertId,
      title,
      available: summarizeSeasonalCapacity(settings, [{ status, requested, approved, execution: null }])
        .map(row => [row.service, row.available]),
    });
  }

  await db.commit();
  console.log(JSON.stringify({ email, password, scenarios: seeded }, null, 2));
} catch (error) {
  await db.rollback();
  throw error;
} finally {
  await db.end();
}
