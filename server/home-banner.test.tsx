import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { organizationSettings } from "../drizzle/schema";
import {
  DEFAULT_HOME_BANNER,
  HOME_BANNER_PERMISSIONS,
  HOME_BANNER_PERMISSION_IDS,
  HOME_BANNER_PRESETS,
  getHexContrastColor,
  homeBannerSettingsSchema,
  isValidHomeBannerUrl,
  normalizeHexColor,
  resolveHomeBanner,
} from "../shared/homeBanner";
import {
  sectionPermissionDependents,
  sectionPermissionPrerequisite,
  sectionPermissionSelection,
} from "../shared/sectionPermissions";
import { isStrictPermission } from "../client/src/hooks/usePermission";
import { hasRouteAccess, resolvePostLoginRedirect } from "../client/src/lib/routePermissions";

const state = vi.hoisted(() => ({
  user: {
    id: 1,
    name: "مدير النظام",
    email: "admin@example.com",
    role: "super_admin",
    status: "active",
  } as any,
  permissions: [] as string[],
  orgRows: [] as any[],
  updatedPayloads: [] as any[],
  insertedPayloads: [] as any[],
  uploadedImages: [] as { key: string; bytes: Buffer; mimeType: string }[],
  data: {} as Record<string, any>,
  location: "/settings/home-banner",
}));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({
    user: state.user,
    isAuthenticated: Boolean(state.user),
    loading: false,
    logout: vi.fn(),
  }),
}));

vi.mock("wouter", () => ({
  Link: ({ href, children }: any) => <a href={href}>{children}</a>,
  useLocation: () => [state.location, vi.fn()],
  useRoute: () => [true, { id: state.location.split("/")[state.location.startsWith("/staff/") ? 3 : 2] }],
  useSearch: () => "",
}));

vi.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ theme: "light", toggleTheme: vi.fn() }),
}));

vi.mock("@/lib/trpc", () => {
  function proxy(path: string[] = []): any {
    return new Proxy(() => undefined, {
      get: (_target, name: string) => {
        if (name === "useQuery") {
          return (_input: any, options: any = {}) => {
            const key = path.join(".");
            const enabled = options.enabled !== false;
            if (key === "permissions.getUserPermissions") {
              return { data: enabled ? state.permissions : undefined, isLoading: false, error: null, refetch: vi.fn() };
            }
            return {
              data: enabled ? state.data[key] : undefined,
              isLoading: false,
              isFetching: false,
              error: null,
              refetch: vi.fn(),
            };
          };
        }
        if (name === "useMutation") {
          return () => ({ mutate: vi.fn(), isPending: false });
        }
        if (name === "useUtils") return () => proxy();
        if (name === "invalidate") return vi.fn();
        return proxy([...path, name]);
      },
    });
  }
  return { trpc: proxy() };
});

vi.mock("./db", () => {
  const db = {
    select: () => ({
      from: (table: any) => {
        const rows = getTableName(table) === "organization_settings" ? state.orgRows : [];
        const chain: any = {
          leftJoin: () => chain,
          where: () => chain,
          orderBy: () => chain,
          limit: () => chain,
          for: () => chain,
          then: (resolve: any, reject?: any) => Promise.resolve(rows).then(resolve, reject),
        };
        return chain;
      },
    }),
    insert: () => ({
      values: async (vals: any) => {
        state.insertedPayloads.push(vals);
        state.orgRows.push({ id: 1, ...vals });
        return [{ id: 1 }];
      },
    }),
    update: () => ({
      set: (vals: any) => ({
        where: async () => {
          state.updatedPayloads.push(vals);
          Object.assign(state.orgRows[0], vals);
        },
      }),
    }),
  };
  return { getDb: async () => ({ ...db, transaction: async (run: (tx: typeof db) => unknown) => run(db) }) };
});

vi.mock("./permissions", () => ({
  calculateUserPermissions: async () => state.permissions,
}));

vi.mock("./seoHelper", () => ({
  invalidateSeoCache: vi.fn(),
}));

vi.mock("./storage", () => ({
  getAccessToken: vi.fn(),
  isOneDriveConfigured: () => false,
  storagePut: async (key: string, bytes: Buffer, mimeType: string) => {
    state.uploadedImages.push({ key, bytes, mimeType });
    return { key, url: `/uploads/${key}` };
  },
}));

import { organizationRouter } from "./routers/organization";

let LandingPage: React.ComponentType;
let HomeBannerSettings: React.ComponentType;
let HomeBannerPreview: React.ComponentType<any>;
let HomeAnnouncementBanner: React.ComponentType<any>;
let RoleEdit: React.ComponentType;
let RolePermissions: React.ComponentType;
let UserPermissions: React.ComponentType;

beforeAll(async () => {
  vi.stubGlobal("React", React);
  LandingPage = (await import("../client/src/pages/LandingPage")).default;
  HomeBannerSettings = (await import("../client/src/pages/HomeBannerSettings")).default;
  HomeBannerPreview = (await import("../client/src/components/HomeBannerPreview")).HomeBannerPreview;
  HomeAnnouncementBanner = (await import("../client/src/components/HomeAnnouncementBanner")).HomeAnnouncementBanner;
  RoleEdit = (await import("../client/src/pages/RoleEdit")).default;
  RolePermissions = (await import("../client/src/pages/RolePermissions")).default;
  UserPermissions = (await import("../client/src/pages/UserPermissions")).default;
});

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
  state.user = {
    id: 1,
    name: "مدير النظام",
    email: "admin@example.com",
    role: "super_admin",
    status: "active",
  };
  state.permissions = [];
  state.orgRows = [];
  state.updatedPayloads = [];
  state.insertedPayloads = [];
  state.uploadedImages = [];
  state.location = "/settings/home-banner";
  state.data = {
    "notifications.getUnreadCount": { count: 0 },
    "notifications.getRecent": [],
    "organization.getSettings": {
      organizationName: "بوابة منارة",
      organizationNameShort: "لإدارة طلبات المساجد",
      homeBanner: DEFAULT_HOME_BANNER,
    },
    "organization.getHomeBannerSettings": { state: "configured", banner: DEFAULT_HOME_BANNER },
  };
});

describe("Home announcement banner, settings, and permissions", () => {
  it("provides Ramadan rehabilitation defaults and validates URLs safely", () => {
    expect(DEFAULT_HOME_BANNER.enabled).toBe(true);
    expect(DEFAULT_HOME_BANNER.buttonText).toBe("التأهيل الرمضاني");
    expect(DEFAULT_HOME_BANNER.buttonUrl).toBe("/requester/mawasim");

    expect(isValidHomeBannerUrl("/requester/mawasim")).toBe(true);
    expect(isValidHomeBannerUrl("https://example.org/campaign")).toBe(true);
    expect(isValidHomeBannerUrl("//evil.example.com")).toBe(false);
    expect(isValidHomeBannerUrl("javascript:alert(1)")).toBe(false);

    const resolved = resolveHomeBanner({ buttonUrl: "//bad", title: "إعلان طارئ" });
    expect(resolved.title).toBe("إعلان طارئ");
    expect(resolved.buttonUrl).toBe("/requester/mawasim");
    expect(resolveHomeBanner("{invalid json")).toEqual(DEFAULT_HOME_BANNER);
  });

  it("enforces strict permissions, prerequisites, route access, and safe post-login redirects", () => {
    expect(HOME_BANNER_PERMISSION_IDS).toEqual([
      "settings_home_banner.view",
      "settings_home_banner.edit",
      "settings_home_banner.delete",
    ]);
    expect(isStrictPermission("settings_home_banner.view")).toBe(true);
    expect(isStrictPermission("settings_home_banner.edit")).toBe(true);
    expect(sectionPermissionPrerequisite("settings_home_banner.edit")).toBe("settings_home_banner.view");
    expect(sectionPermissionDependents("settings_home_banner.view")).toContain("settings_home_banner.edit");
    expect(sectionPermissionSelection(["settings_home_banner.edit"])).not.toContain("settings_home_banner.edit");
    expect(sectionPermissionSelection(["settings_home_banner.view", "settings_home_banner.edit"])).toEqual([
      "settings_home_banner.view",
      "settings_home_banner.edit",
    ]);
    expect(sectionPermissionDependents("settings_home_banner.view")).not.toContain("settings_home_banner.create");
    expect(sectionPermissionDependents("settings_home_banner.view")).toContain("settings_home_banner.delete");
    expect(sectionPermissionSelection(HOME_BANNER_PERMISSION_IDS)).toEqual(HOME_BANNER_PERMISSION_IDS);
    expect(sectionPermissionSelection(["settings_home_banner.view", "settings_home_banner.create"])).toEqual(["settings_home_banner.view"]);
    for (const id of HOME_BANNER_PERMISSION_IDS.slice(1)) {
      expect(sectionPermissionPrerequisite(id)).toBe("settings_home_banner.view");
      expect(sectionPermissionSelection([id])).toEqual([]);
      expect(isStrictPermission(id)).toBe(true);
    }

    expect(hasRouteAccess("/settings/home-banner", "projects_office", [], false)).toBe(false);
    expect(hasRouteAccess("/settings/home-banner", "projects_office", ["*"], false)).toBe(false);
    expect(hasRouteAccess("/settings/home-banner", "projects_office", ["settings_home_banner.create"], false)).toBe(false);
    expect(hasRouteAccess("/settings/home-banner", "projects_office", ["settings_home_banner.view"], false)).toBe(true);

    expect(
      resolvePostLoginRedirect("?redirect=%2Frequester%2Fmawasim", { role: "service_requester", permissions: [] }, "/requester"),
    ).toBe("/requester/mawasim");
    expect(
      resolvePostLoginRedirect("?redirect=//evil.com", { role: "service_requester", permissions: [] }, "/requester"),
    ).toBe("/requester");
  });

  it("protects updateHomeBanner with settings_home_banner.edit and persists settings", async () => {
    state.orgRows = [{ id: 1, organizationName: "بوابة منارة", homeBanner: null }];
    const caller = organizationRouter.createCaller({
      user: { id: 1, role: "projects_office", status: "active" },
      req: {},
      res: {},
    } as any);

    const initial = await caller.getHomeBanner();
    expect(initial.buttonText).toBe("التأهيل الرمضاني");

    state.permissions = ["settings_home_banner.view"];
    await expect(
      caller.updateHomeBanner({
        ...DEFAULT_HOME_BANNER,
        variant: "rose",
        badgeText: "عاجل",
        title: "صيانة طارئة",
        description: "نداء عاجل للمساجد المتضررة",
        buttonText: "تقديم بلاغ",
        buttonUrl: "/request-form-dynamic",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.permissions = ["settings_home_banner.view", "settings_home_banner.edit"];
    const updated = await caller.updateHomeBanner({
      ...DEFAULT_HOME_BANNER,
      variant: "rose",
      badgeText: "عاجل",
      title: "صيانة طارئة",
      description: "نداء عاجل للمساجد المتضررة",
      buttonText: "تقديم بلاغ",
      buttonUrl: "/request-form-dynamic",
    });
    expect(updated.variant).toBe("rose");
    expect(state.updatedPayloads.at(-1)?.homeBanner).toEqual(updated);
  });

  it("enforces edit and delete independently across the banner lifecycle", async () => {
    state.orgRows = [{ id: 1, organizationName: "بوابة منارة", homeBanner: null }];
    const caller = organizationRouter.createCaller({ user: state.user, req: {}, res: {} } as any);
    state.permissions = ["*"];
    await expect(caller.getHomeBannerSettings()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await caller.getHomeBanner()).toEqual(DEFAULT_HOME_BANNER);

    state.permissions = ["settings_home_banner.view", "settings_home_banner.create"];
    expect((await caller.getHomeBannerSettings()).state).toBe("default");
    await expect(caller.updateHomeBanner(DEFAULT_HOME_BANNER)).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.permissions = ["settings_home_banner.view", "settings_home_banner.edit"];
    const created = await caller.updateHomeBanner({ ...DEFAULT_HOME_BANNER, enabled: false });
    expect((await caller.getHomeBannerSettings()).state).toBe("configured");
    await expect(caller.deleteHomeBanner()).rejects.toMatchObject({ code: "FORBIDDEN" });
    const edited = await caller.updateHomeBanner({ ...created, enabled: true, title: "إعلان جديد" });
    expect((await caller.getHomeBanner()).title).toBe(edited.title);

    state.permissions = ["settings_home_banner.view", "settings_home_banner.delete"];
    await expect(caller.updateHomeBanner(created)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await caller.deleteHomeBanner()).state).toBe("deleted");
    expect((await caller.getSettings()).homeBanner.enabled).toBe(false);
    expect((await caller.getHomeBanner()).enabled).toBe(false);
    expect(await caller.getHomeBannerSettings()).toMatchObject({ state: "deleted" });
    const updateCount = state.updatedPayloads.length;
    await caller.deleteHomeBanner();
    expect(state.updatedPayloads).toHaveLength(updateCount);

    state.permissions = ["settings_home_banner.view", "settings_home_banner.edit"];
    await expect(caller.updateHomeBanner(edited)).resolves.toEqual(edited);
    expect((await caller.getHomeBannerSettings()).state).toBe("configured");
  });

  it("persists and renders banner dimensions while keeping them on updates from older clients", async () => {
    state.orgRows = [{ id: 1, organizationName: "بوابة منارة", homeBanner: null }];
    state.permissions = ["settings_home_banner.view", "settings_home_banner.edit"];
    const caller = organizationRouter.createCaller({ user: state.user, req: {}, res: {} } as any);
    const dimensions = { widthPx: 1500.5, minHeightPx: 900, maxHeightPx: 1000, radiusPx: 120 };

    await expect(caller.updateHomeBanner({
      ...DEFAULT_HOME_BANNER,
      dimensions: { ...dimensions, widthPx: -1 },
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.updatedPayloads).toHaveLength(0);

    await caller.updateHomeBanner({ ...DEFAULT_HOME_BANNER, dimensions });
    const { dimensions: _dimensions, ...legacyDraft } = DEFAULT_HOME_BANNER;
    await caller.updateHomeBanner({ ...legacyDraft, title: "عنوان جديد" });
    const saved = await caller.getHomeBanner();
    expect(saved.dimensions).toEqual(dimensions);
    expect((await caller.getHomeBannerSettings()).banner.dimensions).toEqual(dimensions);

    state.user = null;
    state.data["organization.getSettings"] = { homeBanner: saved };
    const landing = renderToStaticMarkup(<LandingPage />);
    expect(landing).toContain("max-width:1500.5px;min-height:900px;max-height:1000px;border-radius:120px");

    state.user = { id: 1, name: "موظف", role: "projects_office", status: "active" };
    const responsiveDimensions = { ...dimensions, minHeightPx: 360, mobileMinHeightPx: 280, maxHeightPx: 0 };
    const fontSizes = { title: 32, description: 16, badgeText: 12, buttonText: 18, secondaryNote: 14 };
    const updated = await caller.updateHomeBanner({ ...DEFAULT_HOME_BANNER, dimensions: responsiveDimensions, fontSizes });
    expect(updated.dimensions).toEqual(responsiveDimensions);
    expect(updated.fontSizes).toEqual(fontSizes);
    const responsiveBanner = renderToStaticMarkup(<HomeAnnouncementBanner banner={updated} />);
    expect(responsiveBanner).toContain("--banner-mobile-height:280px;--banner-desktop-height:360px");
    expect(responsiveBanner).toContain("max-md:h-(--banner-mobile-height)");
    expect(responsiveBanner).toContain("md:h-(--banner-desktop-height)");
    for (const size of Object.values(fontSizes)) {
      expect(responsiveBanner).toContain(`font-size:${size}px`);
    }
  });

  it("shows only the actions allowed for the current banner state", () => {
    state.permissions = ["settings_home_banner.view", "settings_home_banner.delete"];
    const deleteOnly = renderToStaticMarkup(<HomeBannerSettings />);
    expect(deleteOnly).not.toContain("حذف البانر");
    expect(deleteOnly).not.toContain("حفظ التعديلات");

    state.permissions = ["settings_home_banner.view"];
    const existing = renderToStaticMarkup(<HomeBannerSettings />);
    expect(existing).not.toContain("حفظ التعديلات");
    expect(existing).not.toContain("حذف البانر");
    state.data["organization.getHomeBannerSettings"] = { state: "deleted", banner: { ...DEFAULT_HOME_BANNER, enabled: false } };
    const deleted = renderToStaticMarkup(<HomeBannerSettings />);
    expect(deleted).toContain("لا يوجد بانر في الصفحة الرئيسية حاليًا.");
    expect(deleted).not.toContain("حفظ البانر");

    state.permissions = ["settings_home_banner.view", "settings_home_banner.edit"];
    const editOnly = renderToStaticMarkup(<HomeBannerSettings />);
    expect(editOnly).toContain("حفظ البانر");
    expect(editOnly).toContain('type="file"');
  });

  it.each([
    "/users/1/permissions",
    "/staff/roles/board_chairman",
    "/roles/new",
    "/roles/custom_role_1781420621086/edit",
  ])("lists the active banner permissions in %s", location => {
    state.location = location;
    const roles = [
      { id: "board_chairman", nameAr: "رئيس مجلس الإدارة", isSystem: true },
      { id: "custom_role_1781420621086", nameAr: "دور مخصص", isSystem: false },
    ];
    Object.assign(state.data, {
      "permissions.getRole": roles[1],
      "permissions.getRoles": roles,
      "permissions.getRolePermissions": [],
      "users.getById": { id: 1, role: "super_admin", name: "مدير النظام" },
      "permissions.getUserRoles": [],
      "permissions.getUserRolePermissions": [],
      "permissions.getUserDirectPermissions": [],
      "permissions.getStructure": [{
        id: "settings_home_banner",
        nameAr: "بانر الصفحة الرئيسية",
        permissions: HOME_BANNER_PERMISSIONS,
      }],
    });
    const Page = location.startsWith("/users/") ? UserPermissions : location.startsWith("/staff/") ? RolePermissions : RoleEdit;
    const html = renderToStaticMarkup(<Page />);
    for (const permission of HOME_BANNER_PERMISSIONS) expect(html).toContain(permission.nameAr);
    expect(html).not.toContain("إضافة بانر للصفحة الرئيسية");
  });

  it("renders banner on LandingPage when enabled and respects permissions on HomeBannerSettings", () => {
    state.user = null;
    const landingEnabled = renderToStaticMarkup(<LandingPage />);
    expect(landingEnabled).toContain("التأهيل الرمضاني");
    expect(landingEnabled).toContain('href="/requester/mawasim"');
    expect(landingEnabled).toContain("sm:pb-24 md:pb-32");
    expect(landingEnabled).toContain("h-6 sm:h-7 md:h-9");
    expect(landingEnabled).toContain("-mt-12 px-4 sm:-mt-16 sm:px-6 md:-mt-20");
    expect(landingEnabled).toContain("max-width:960px");
    expect(landingEnabled).toContain("border-radius:20px");
    const announcement = landingEnabled.indexOf('<aside aria-label="إعلان الصفحة الرئيسية"');
    expect(announcement).toBeGreaterThan(landingEnabled.indexOf("طلب خدمة جديدة"));
    expect(announcement).toBeLessThan(landingEnabled.indexOf("طلب خدمة لمسجدك"));
    expect(landingEnabled).not.toContain('aria-haspopup="dialog"');

    state.data["organization.getSettings"] = {
      organizationName: "بوابة منارة",
      homeBanner: { ...DEFAULT_HOME_BANNER, enabled: false },
    };
    const landingDisabled = renderToStaticMarkup(<LandingPage />);
    expect(landingDisabled).not.toContain('aria-label="إعلان الصفحة الرئيسية"');
    expect(landingDisabled).not.toContain('href="/requester/mawasim"');

    const hiddenBanner = renderToStaticMarkup(
      <HomeAnnouncementBanner banner={{ ...DEFAULT_HOME_BANNER, enabled: false }} />,
    );
    expect(hiddenBanner).toBe("");

    state.user = { id: 1, name: "موظف", role: "projects_office", status: "active" };
    state.permissions = [];
    const deniedSettings = renderToStaticMarkup(<HomeBannerSettings />);
    expect(deniedSettings).toContain("ليس لديك صلاحية الوصول إلى إعدادات بانر الصفحة الرئيسية");

    state.permissions = ["settings_home_banner.view"];
    const viewOnlySettings = renderToStaticMarkup(<HomeBannerSettings />);
    expect(viewOnlySettings).toContain("تعديل محتوى البانر يتطلب صلاحية");
    expect(viewOnlySettings).not.toContain(">حفظ التعديلات<");
    expect(viewOnlySettings).not.toContain("قالب: إعلان خدمة / نداء طارئ");
    expect(viewOnlySettings).not.toContain('type="file"');

    state.permissions = ["settings_home_banner.view", "settings_home_banner.edit"];
    state.data["organization.getHomeBannerSettings"] = {
      state: "configured",
      banner: {
        ...DEFAULT_HOME_BANNER,
        image: { url: `/uploads/organization/home-banner-${"a".repeat(64)}.png`, layout: "cover", focus: "left", alt: "مسجد" },
      },
    };
    const editableSettings = renderToStaticMarkup(<HomeBannerSettings />);
    expect(editableSettings).toContain(">حفظ التعديلات<");
    expect(editableSettings).toContain("نسخ الرابط المباشر");
    expect(editableSettings).not.toContain("قالب: إعلان خدمة / نداء طارئ");
    expect(editableSettings).not.toContain("قالب: حملة التأهيل الرمضاني");
    expect(editableSettings).toContain("أزرق بحري");
    expect(editableSettings).toContain("موف");
    expect(editableSettings).toContain("لون مخصص");
    expect(editableSettings).not.toContain("أزرق مخضر");
    expect(editableSettings).not.toContain("كهرماني");
    expect(editableSettings).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(editableSettings).toContain("معاينة حية");
    expect(editableSettings).toContain('<iframe title="معاينة الصفحة الرئيسية"');
    expect(editableSettings).not.toContain('id="preview-banner-widthPx"');
    expect(editableSettings).not.toContain('id="preview-banner-maxHeightPx"');
    expect(editableSettings).toContain('id="preview-banner-minHeightPx"');
    expect(editableSettings).toContain('id="preview-banner-mobileMinHeightPx"');
    expect(editableSettings).toContain('id="banner-font-title"');
    expect(editableSettings).not.toContain('id="banner-widthPx"');
    expect(editableSettings).not.toContain('id="banner-minHeightPx"');
    expect(editableSettings).not.toContain('id="banner-maxHeightPx"');
    expect(editableSettings).not.toContain('id="banner-radiusPx"');
    expect(editableSettings).toContain('aria-label="طريقة عرض الصورة"');
    expect(editableSettings).toContain("تفعيل البانر في الصفحة الرئيسية");
    expect(editableSettings).toContain("المحتوى والرابط");
    expect(editableSettings).toContain("المظهر والصورة");
    expect(editableSettings).toContain("الأبعاد والخطوط");
    expect(editableSettings).toContain("ظاهر للزوار");
    expect(editableSettings).toContain('aria-label="تكبير العنوان الرئيسي"');
    expect(editableSettings).not.toContain("حذف البانر");
    expect(editableSettings).not.toContain('type="number"');
    expect(editableSettings).toContain('id="banner-font-title"');
    expect(editableSettings).toContain('value="30"');
    expect(editableSettings).not.toContain("وصف الصورة لقارئات الشاشة");
    expect(editableSettings).not.toContain("موضع التركيز عند قصّ الصورة");
    expect(editableSettings).not.toContain("إظهاره في لوحة طالب الخدمة");
    expect(editableSettings).not.toContain('href="/requester/mawasim"');

    state.data["organization.getHomeBannerSettings"] = {
      state: "configured",
      banner: { ...DEFAULT_HOME_BANNER, enabled: false },
    };
    const disabledBannerSettings = renderToStaticMarkup(<HomeBannerSettings />);
    expect(disabledBannerSettings).toContain('<iframe title="معاينة الصفحة الرئيسية"');
    expect(disabledBannerSettings).toContain("البانر مخفي في الصفحة الرئيسية.");
    expect(disabledBannerSettings).toContain("إظهار البانر");

    const interactiveBanner = renderToStaticMarkup(
      <HomeAnnouncementBanner banner={DEFAULT_HOME_BANNER} preview onEditText={vi.fn()} />,
    );
    expect(interactiveBanner).toContain("اضغط لتعديل نص الشارة");
    expect(interactiveBanner).toContain("اضغط لتعديل الملاحظة");
    expect(interactiveBanner).toContain("bg-white dark:bg-card");

    const mobilePreview = renderToStaticMarkup(
      <HomeBannerPreview banner={DEFAULT_HOME_BANNER} width={390} height={844} />,
    );
    expect(mobilePreview).toContain("9:41");
    expect(mobilePreview).toContain("rounded-[50px]");
    expect(mobilePreview).toContain("inset(0 round 40px)");
    expect(mobilePreview).toContain("transition-all duration-500");

    const customBanner = renderToStaticMarkup(
      <HomeAnnouncementBanner banner={{ ...DEFAULT_HOME_BANNER, variant: "custom", customColor: "#1d4ed8" }} />,
    );
    expect(customBanner).toContain("background-color:#1d4ed8");
    expect(resolveHomeBanner({ variant: "teal" }).variant).toBe("navy");
    expect(resolveHomeBanner({ variant: "amber" }).variant).toBe("purple");
  });

  it("publishes an uploaded banner image with the layout, focus, and text in the same update", async () => {
    state.orgRows = [{ id: 1, organizationName: "بوابة منارة", homeBanner: null }];
    const caller = organizationRouter.createCaller({
      user: { id: 1, role: "projects_office", status: "active" },
      req: {},
      res: {},
    } as any);
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
    const draft = {
      ...DEFAULT_HOME_BANNER,
      title: "حملة عمارة المساجد",
      description: "تعرّف على الحملة\nوساهم معنا",
      image: { url: "", alt: "مسجد عند الغروب", layout: "cover", focus: "left" } as const,
      imageUpload: { mimeType: "image/png", base64: png } as const,
    };

    state.permissions = ["settings_home_banner.view"];
    await expect(caller.updateHomeBanner(draft)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(state.uploadedImages).toHaveLength(0);

    state.permissions.push("settings_home_banner.edit");
    await expect(caller.updateHomeBanner({
      ...draft,
      imageUpload: { ...draft.imageUpload, base64: Buffer.from("not an image").toString("base64") },
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.uploadedImages).toHaveLength(0);
    expect(state.updatedPayloads).toHaveLength(0);

    const saved = await caller.updateHomeBanner(draft);
    expect(saved.image).toEqual({
      ...draft.image,
      url: expect.stringMatching(/^\/uploads\/organization\/home-banner-[a-f0-9]{64}\.png$/),
    });
    expect(state.uploadedImages).toEqual([{
      key: saved.image?.url.slice("/uploads/".length),
      bytes: Buffer.from(png, "base64"),
      mimeType: "image/png",
    }]);
    expect(state.updatedPayloads.at(-1)?.homeBanner).toEqual(saved);

    state.orgRows[0].homeBanner = JSON.stringify(saved);
    expect(await caller.getHomeBanner()).toEqual(saved);
    expect((await caller.getSettings()).homeBanner).toEqual(saved);
    const { image: _image, ...legacySettings } = saved;
    const editedByLegacyClient = await caller.updateHomeBanner({ ...legacySettings, title: "عنوان جديد" });
    expect(editedByLegacyClient.image).toEqual(saved.image);

    const removed = await caller.updateHomeBanner({ ...saved, image: null });
    expect(removed.image).toBeNull();

    const html = renderToStaticMarkup(<HomeAnnouncementBanner banner={saved} />);
    expect(html).toContain('alt="مسجد عند الغروب"');
    expect(html).toContain("object-position:left");
    expect(html).toContain("حملة عمارة المساجد");
    expect(html).toContain("whitespace-pre-line");
    expect(html).toContain('href="/requester/mawasim"');
    expect(html).not.toContain("@2xl:min-h-76");
    expect(renderToStaticMarkup(<HomeAnnouncementBanner banner={removed} />)).not.toContain("<img");
    const sideBannerHtml = renderToStaticMarkup(
      <HomeAnnouncementBanner
        banner={{
          ...DEFAULT_HOME_BANNER,
          image: { url: `/uploads/organization/home-banner-${"b".repeat(64)}.png`, layout: "side", focus: "center", alt: "حملة جديدة" },
        }}
      />,
    );
    expect(sideBannerHtml).toContain("@2xl:min-h-44");
    expect(sideBannerHtml).not.toContain("@2xl:min-h-64");
  });

  it("supports navy, mauve, and custom hex color presets, persistence, and contrast rendering", async () => {
    expect(normalizeHexColor("#1E3A5F")).toBe("#1e3a5f");
    expect(normalizeHexColor("#AbC")).toBe("#aabbcc");
    expect(normalizeHexColor("not-hex")).toBeNull();
    expect(getHexContrastColor("#1e3a5f")).toBe("#ffffff");
    expect(getHexContrastColor("#fef08a")).toBe("#0f172a");

    expect(
      homeBannerSettingsSchema.safeParse({
        ...DEFAULT_HOME_BANNER,
        variant: "custom",
        customColor: "",
      }).success,
    ).toBe(false);

    state.permissions = ["settings_home_banner.view", "settings_home_banner.edit"];
    state.data["organization.getHomeBannerSettings"] = {
      state: "configured",
      banner: { ...DEFAULT_HOME_BANNER, variant: "custom", customColor: "#1e3a5f" },
    };
    const settingsHtml = renderToStaticMarkup(<HomeBannerSettings />);
    expect(settingsHtml).toContain("أزرق بحري");
    expect(settingsHtml).toContain("موف غامق");
    expect(settingsHtml).toContain("لون مخصص");
    expect(settingsHtml).toContain("قوالب جاهزة لتعبئة النصوص والإعدادات تلقائياً لتسريع الإعداد:");
    expect(settingsHtml).toContain('type="color"');
    expect(settingsHtml).toContain('value="#1e3a5f"');

    const urgentPreset = HOME_BANNER_PRESETS[1].data;
    expect(shouldConfirmBannerPresetOverwrite(DEFAULT_HOME_BANNER, DEFAULT_HOME_BANNER, false, urgentPreset)).toBe(false);
    expect(shouldConfirmBannerPresetOverwrite({ ...DEFAULT_HOME_BANNER, title: "عنوان مخصص" }, DEFAULT_HOME_BANNER, true, urgentPreset)).toBe(true);
    expect(shouldConfirmBannerPresetOverwrite({ ...DEFAULT_HOME_BANNER, title: "عنوان محفوظ مسبقاً" }, { ...DEFAULT_HOME_BANNER, title: "عنوان محفوظ مسبقاً" }, false, urgentPreset)).toBe(true);

    const navyHtml = renderToStaticMarkup(
      <HomeAnnouncementBanner banner={{ ...DEFAULT_HOME_BANNER, variant: "navy" }} />,
    );
    expect(navyHtml).toContain("bg-blue-900");

    const mauveHtml = renderToStaticMarkup(
      <HomeAnnouncementBanner banner={{ ...DEFAULT_HOME_BANNER, variant: "mauve" }} />,
    );
    expect(mauveHtml).toContain("bg-fuchsia-900");

    const darkCustomHtml = renderToStaticMarkup(
      <HomeAnnouncementBanner banner={{ ...DEFAULT_HOME_BANNER, variant: "custom", customColor: "#1e3a5f" }} />,
    );
    expect(darkCustomHtml).toContain("background-color:#1e3a5f");
    expect(darkCustomHtml).toContain("color:#ffffff");

    const lightCustomHtml = renderToStaticMarkup(
      <HomeAnnouncementBanner banner={{ ...DEFAULT_HOME_BANNER, variant: "custom", customColor: "#fef08a" }} />,
    );
    expect(lightCustomHtml).toContain("background-color:#fef08a");
    expect(lightCustomHtml).toContain("color:#0f172a");

    state.orgRows = [{ id: 1, organizationName: "بوابة منارة", homeBanner: null }];
    const caller = organizationRouter.createCaller({ user: state.user, req: {}, res: {} } as any);
    const savedCustom = await caller.updateHomeBanner({
      ...DEFAULT_HOME_BANNER,
      variant: "custom",
      customColor: "#5C2751",
    });
    expect(savedCustom.variant).toBe("custom");
    expect(savedCustom.customColor).toBe("#5c2751");
    expect((await caller.getHomeBanner()).customColor).toBe("#5c2751");
  });

  it("supports customizable banner height, width, and borderRadius with slim responsive defaults", async () => {
    expect(DEFAULT_HOME_BANNER.bannerHeight).toBe(168);
    expect(DEFAULT_HOME_BANNER.bannerWidth).toBe(1024);
    expect(DEFAULT_HOME_BANNER.borderRadius).toBe(16);

    state.permissions = ["settings_home_banner.view", "settings_home_banner.edit"];
    state.data["organization.getHomeBannerSettings"] = {
      state: "configured",
      banner: { ...DEFAULT_HOME_BANNER, bannerHeight: 156, bannerWidth: 920, borderRadius: 12 },
    };
    const settingsHtml = renderToStaticMarkup(<HomeBannerSettings />);
    expect(settingsHtml).toContain("أبعاد البانر وتدوير الحواف");
    expect(settingsHtml).toContain("الارتفاع");
    expect(settingsHtml).toContain("العرض");
    expect(settingsHtml).toContain("تدوير الحواف");
    expect(settingsHtml).toContain("استعادة الأبعاد الافتراضية");
    expect(settingsHtml).toContain('aria-label="معاينة البانر في الصفحة الرئيسية"');
    expect(settingsHtml).toContain("محاكاة حية لظهور البانر في الصفحة الرئيسية قبل تسجيل الدخول");
    expect(settingsHtml).toContain("920×156px · R12");

    const customDimHtml = renderToStaticMarkup(
      <HomeAnnouncementBanner
        banner={{
          ...DEFAULT_HOME_BANNER,
          bannerHeight: 156,
          bannerWidth: 920,
          borderRadius: 12,
          image: { url: `/uploads/organization/home-banner-${"b".repeat(64)}.png`, layout: "side", focus: "center", alt: "بانر" },
        }}
      />,
    );
    expect(customDimHtml).toContain("max-width:min(100%, 920px)");
    expect(customDimHtml).toContain("border-radius:12px");
    expect(customDimHtml).toContain("--banner-height:156px");
    expect(customDimHtml).not.toContain("min-h-76");
    expect(customDimHtml).not.toContain("@2xl:min-h-64");

    state.orgRows = [{ id: 1, organizationName: "بوابة منارة", homeBanner: null }];
    const caller = organizationRouter.createCaller({ user: state.user, req: {}, res: {} } as any);
    const saved = await caller.updateHomeBanner({
      ...DEFAULT_HOME_BANNER,
      bannerHeight: 180,
      bannerWidth: 1120,
      borderRadius: 20,
    });
    expect(saved.bannerHeight).toBe(180);
    expect(saved.bannerWidth).toBe(1120);
    expect(saved.borderRadius).toBe(20);
    expect(await caller.getHomeBanner()).toEqual(saved);
  });
});
