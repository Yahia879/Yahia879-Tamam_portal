import {
  DEFAULT_BRAND_IDENTITY,
  getContrastLevel,
  getContrastRatio,
  type BrandIdentityConfig,
} from "../../../shared/brandIdentity";
import { invalidateSeoCache } from "../../seoHelper";
import {
  buildMergedBrandIdentity,
  persistBrandColorsToDb,
  readBrandColorsFromDb,
  readExtendedBrandConfig,
  readFallbackColorsFromFile,
  writeExtendedBrandConfig,
} from "./branding.repository";
import type { BrandingThemeUpdateInput } from "./branding.validation";

export function evaluateBrandContrast(colors: BrandIdentityConfig["colors"]) {
  const onPrimary1White = getContrastRatio(colors.colorPrimary1, "#FFFFFF");
  const onPrimary2Dark = getContrastRatio(colors.colorPrimary2, "#111827");
  return {
    primary1OnWhite: {
      ratio: onPrimary1White,
      level: getContrastLevel(onPrimary1White),
    },
    primary2OnDark: {
      ratio: onPrimary2Dark,
      level: getContrastLevel(onPrimary2Dark),
    },
  };
}

export async function getBrandIdentityTheme(): Promise<{
  theme: BrandIdentityConfig;
  contrast: ReturnType<typeof evaluateBrandContrast>;
  source: "database" | "file" | "default";
}> {
  const [dbRow, fileExt] = await Promise.all([
    readBrandColorsFromDb(),
    readExtendedBrandConfig(),
  ]);

  if (dbRow) {
    const extended = {
      ...fileExt.extended,
      metaTitle: dbRow.metaTitle || fileExt.extended.metaTitle,
    };
    const theme = buildMergedBrandIdentity(dbRow.colors, extended, fileExt.updatedAt);
    return {
      theme,
      contrast: evaluateBrandContrast(theme.colors),
      source: "database",
    };
  }

  const fallbackColors = await readFallbackColorsFromFile();
  const theme = buildMergedBrandIdentity(
    fallbackColors,
    fileExt.extended,
    fileExt.updatedAt
  );
  return {
    theme,
    contrast: evaluateBrandContrast(theme.colors),
    source: fileExt.updatedAt ? "file" : "default",
  };
}

export async function updateBrandIdentityTheme(
  input: BrandingThemeUpdateInput,
  userId: number
): Promise<{
  theme: BrandIdentityConfig;
  contrast: ReturnType<typeof evaluateBrandContrast>;
  persistedInDatabase: boolean;
}> {
  const updatedAt = await writeExtendedBrandConfig(input.extended, input.colors, userId);

  let persistedInDatabase = false;
  try {
    persistedInDatabase = await persistBrandColorsToDb(
      input.colors,
      input.extended.metaTitle,
      userId
    );
  } catch {
    persistedInDatabase = false;
  }

  invalidateSeoCache();

  const theme = buildMergedBrandIdentity(input.colors, input.extended, updatedAt);
  return {
    theme,
    contrast: evaluateBrandContrast(theme.colors),
    persistedInDatabase,
  };
}

export async function resetBrandIdentityTheme(userId: number) {
  return updateBrandIdentityTheme(
    {
      colors: { ...DEFAULT_BRAND_IDENTITY.colors },
      extended: { ...DEFAULT_BRAND_IDENTITY.extended },
    },
    userId
  );
}
