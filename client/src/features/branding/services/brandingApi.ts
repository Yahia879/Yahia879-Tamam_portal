import type { BrandIdentityConfig } from "@shared/brandIdentity";
import { sanitizeBrandIdentity } from "@shared/brandIdentity";

export interface BrandThemeApiResponse {
  theme: BrandIdentityConfig;
  source?: "database" | "file" | "default";
  persistedInDatabase?: boolean;
  success?: boolean;
  message?: string;
}

export async function fetchBrandTheme(): Promise<BrandThemeApiResponse | null> {
  try {
    const res = await fetch("/api/branding/theme", {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.theme) return null;
    return {
      theme: sanitizeBrandIdentity(data.theme),
      source: data.source,
    };
  } catch {
    return null;
  }
}

export async function saveBrandTheme(
  payload: BrandIdentityConfig
): Promise<BrandThemeApiResponse> {
  const res = await fetch("/api/branding/theme", {
    method: "PUT",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      colors: payload.colors,
      extended: payload.extended,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || "تعذر حفظ إعدادات الهوية البصرية على الخادم");
  }
  return {
    success: Boolean(data.success),
    message: data.message,
    persistedInDatabase: data.persistedInDatabase,
    theme: sanitizeBrandIdentity(data.theme ?? payload),
  };
}

export async function resetBrandThemeApi(): Promise<BrandThemeApiResponse> {
  const res = await fetch("/api/branding/reset", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ confirm: true }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || "تعذر استعادة الهوية البصرية الرسمية");
  }
  return {
    success: Boolean(data.success),
    message: data.message,
    persistedInDatabase: data.persistedInDatabase,
    theme: sanitizeBrandIdentity(data.theme),
  };
}
