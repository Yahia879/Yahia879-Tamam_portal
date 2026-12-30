import fs from "node:fs";
import path from "node:path";
import {
  BRAND_V2_COLORS,
  DEFAULT_BRAND_EXTENDED,
  type BrandColors,
  type BrandExtendedConfig,
  type BrandIdentityConfig,
  sanitizeBrandIdentity,
} from "../../../shared/brandIdentity";
import { getDb } from "../../db";
import { organizationSettings } from "../../../drizzle/schema";
import { eq } from "drizzle-orm";

const BRAND_CONFIG_DIR = path.join(process.cwd(), "uploads", "organization");
const BRAND_CONFIG_FILE = path.join(BRAND_CONFIG_DIR, "brand-identity.json");

function isSafeConfigPath(targetPath: string): boolean {
  const resolvedRoot = path.resolve(BRAND_CONFIG_DIR);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedRoot + path.sep);
}

export async function readExtendedBrandConfig(): Promise<{
  extended: BrandExtendedConfig;
  updatedAt?: string;
}> {
  try {
    if (!isSafeConfigPath(BRAND_CONFIG_FILE) || !fs.existsSync(BRAND_CONFIG_FILE)) {
      return { extended: { ...DEFAULT_BRAND_EXTENDED } };
    }
    const raw = await fs.promises.readFile(BRAND_CONFIG_FILE, "utf8");
    const parsed = JSON.parse(raw);
    const clean = sanitizeBrandIdentity(parsed);
    return { extended: clean.extended, updatedAt: clean.updatedAt };
  } catch {
    return { extended: { ...DEFAULT_BRAND_EXTENDED } };
  }
}

export async function writeExtendedBrandConfig(
  extended: BrandExtendedConfig,
  colors: BrandColors,
  updatedBy: number
): Promise<string> {
  if (!isSafeConfigPath(BRAND_CONFIG_FILE)) {
    throw new Error("Invalid brand config path");
  }
  await fs.promises.mkdir(BRAND_CONFIG_DIR, { recursive: true });
  const updatedAt = new Date().toISOString();
  const payload = JSON.stringify(
    {
      colors,
      extended,
      updatedAt,
      updatedBy,
    },
    null,
    2
  );
  const tempPath = `${BRAND_CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tempPath, payload, { encoding: "utf8", mode: 0o644 });
  await fs.promises.rename(tempPath, BRAND_CONFIG_FILE);
  return updatedAt;
}

export async function readBrandColorsFromDb(): Promise<{
  id: number | null;
  colors: BrandColors;
  metaTitle: string;
} | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db
      .select({
        id: organizationSettings.id,
        colorPrimary1: organizationSettings.colorPrimary1,
        colorPrimary2: organizationSettings.colorPrimary2,
        colorSecondary1: organizationSettings.colorSecondary1,
        colorSecondary2: organizationSettings.colorSecondary2,
        colorSecondary3: organizationSettings.colorSecondary3,
        colorSecondary4: organizationSettings.colorSecondary4,
        colorSecondary5: organizationSettings.colorSecondary5,
        metaTitle: organizationSettings.metaTitle,
      })
      .from(organizationSettings)
      .orderBy(organizationSettings.id)
      .limit(1);

    const row = rows[0];
    if (!row) {
      return {
        id: null,
        colors: { ...BRAND_V2_COLORS },
        metaTitle: "",
      };
    }

    const sanitized = sanitizeBrandIdentity({ colors: row });
    return {
      id: row.id,
      colors: sanitized.colors,
      metaTitle: row.metaTitle || "",
    };
  } catch {
    return null;
  }
}

export async function persistBrandColorsToDb(
  colors: BrandColors,
  metaTitle: string,
  userId: number
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const existing = await db
    .select({ id: organizationSettings.id })
    .from(organizationSettings)
    .orderBy(organizationSettings.id)
    .limit(1);

  const data = {
    colorPrimary1: colors.colorPrimary1,
    colorPrimary2: colors.colorPrimary2,
    colorSecondary1: colors.colorSecondary1,
    colorSecondary2: colors.colorSecondary2,
    colorSecondary3: colors.colorSecondary3,
    colorSecondary4: colors.colorSecondary4,
    colorSecondary5: colors.colorSecondary5,
    metaTitle: metaTitle.trim() || null,
    updatedBy: userId,
  };

  if (existing.length === 0) {
    await db.insert(organizationSettings).values({
      organizationName: "جمعية عمارة المساجد",
      ...data,
    });
  } else {
    await db
      .update(organizationSettings)
      .set(data)
      .where(eq(organizationSettings.id, existing[0].id));
  }
  return true;
}

export async function readFallbackColorsFromFile(): Promise<BrandColors> {
  try {
    if (!isSafeConfigPath(BRAND_CONFIG_FILE) || !fs.existsSync(BRAND_CONFIG_FILE)) {
      return { ...BRAND_V2_COLORS };
    }
    const raw = await fs.promises.readFile(BRAND_CONFIG_FILE, "utf8");
    const clean = sanitizeBrandIdentity(JSON.parse(raw));
    return clean.colors;
  } catch {
    return { ...BRAND_V2_COLORS };
  }
}

export function buildMergedBrandIdentity(
  colors: BrandColors,
  extended: BrandExtendedConfig,
  updatedAt?: string
): BrandIdentityConfig {
  return {
    colors,
    extended,
    updatedAt,
  };
}
