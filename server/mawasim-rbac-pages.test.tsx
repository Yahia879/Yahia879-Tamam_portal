import React from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  slots: [] as any[],
  cursor: 0,
  effects: [] as (() => void)[],
  dirty: false,
  route: "/roles/new",
  params: { id: "new" } as Record<string, string>,
  data: {} as Record<string, any>,
  mutations: [] as Array<{ path: string; input: any }>,
}));

vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  const changed = (a: any[] | undefined, b: any[] | undefined) =>
    !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  return {
    ...actual,
    useState: (initial: any) => {
      const index = state.cursor++;
      if (!state.slots[index]) {
        state.slots[index] = { value: typeof initial === "function" ? initial() : initial };
      }
      return [
        state.slots[index].value,
        (next: any) => {
          const value = typeof next === "function" ? next(state.slots[index].value) : next;
          if (!Object.is(value, state.slots[index].value)) state.dirty = true;
          state.slots[index].value = value;
        },
      ];
    },
    useEffect: (effect: () => void, deps: any[]) => {
      const index = state.cursor++;
      if (changed(state.slots[index]?.deps, deps)) {
        state.slots[index] = { deps };
        state.effects.push(effect);
      }
    },
    useMemo: (factory: () => any, deps: any[]) => {
      const index = state.cursor++;
      if (changed(state.slots[index]?.deps, deps)) {
        state.slots[index] = { deps, value: factory() };
      }
      return state.slots[index].value;
    },
  };
});

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1, role: "super_admin", permissions: ["*"] } }),
}));
vi.mock("@/components/DashboardLayout", () => ({ default: ({ children }: any) => children }));
vi.mock("wouter", () => ({
  useRoute: (pattern: string) => {
    if (pattern === "/roles/:id/:action?" && state.route.startsWith("/roles/")) return [true, state.params];
    if (pattern === "/staff/roles/:id" && state.route.startsWith("/staff/roles/")) return [true, state.params];
    if (pattern === "/users/:id/permissions" && state.route.startsWith("/users/")) return [true, state.params];
    return [false, null];
  },
  useLocation: () => [state.route, vi.fn()],
}));
vi.mock("@/lib/trpc", () => {
  function proxy(path: string[] = []): any {
    return new Proxy(() => undefined, {
      get: (_target, name: string) => {
        if (name === "useQuery") {
          return () => ({ data: state.data[path.join(".")], isLoading: false });
        }
        if (name === "useMutation") {
          return () => ({
            mutate: (input: any) => state.mutations.push({ path: path.join("."), input }),
            isPending: false,
          });
        }
        if (name === "useUtils") return () => proxy();
        return proxy([...path, name]);
      },
    });
  }
  return { trpc: proxy() };
});

let RoleEdit: () => React.ReactNode;
let RolePermissions: () => React.ReactNode;
let UserPermissions: () => React.ReactNode;

beforeAll(async () => {
  vi.stubGlobal("React", React);
  RoleEdit = (await import("../client/src/pages/RoleEdit")).default;
  RolePermissions = (await import("../client/src/pages/RolePermissions")).default;
  UserPermissions = (await import("../client/src/pages/UserPermissions")).default;
});

beforeEach(() => {
  state.slots = [];
  state.cursor = 0;
  state.effects = [];
  state.dirty = false;
  state.mutations = [];
  const role = { id: "projects_office", roleId: "projects_office", nameAr: "مكتب المشاريع", isSystem: true };
  state.data = {
    "permissions.getRole": role,
    "permissions.getRoles": [role],
    "permissions.getRolePermissions": [],
    "users.getById": { id: 7, role: "projects_office", name: "موظف" },
    "permissions.getUserRoles": [role],
    "permissions.getUserRolePermissions": [],
    "permissions.getUserPermissions": [],
    "permissions.getUserDirectPermissions": [],
    "permissions.getStructure": [],
  };
});

function render(page: () => React.ReactNode): React.ReactNode {
  for (let i = 0; i < 8; i++) {
    state.cursor = 0;
    state.effects = [];
    state.dirty = false;
    const tree = page();
    for (const effect of state.effects) effect();
    if (!state.dirty) return tree;
  }
  throw new Error("Page did not settle");
}

function elements(node: React.ReactNode): React.ReactElement<any>[] {
  const result: React.ReactElement<any>[] = [];
  React.Children.forEach(node, child => {
    if (React.isValidElement(child)) {
      const el = child as React.ReactElement<any>;
      result.push(el, ...elements(el.props.children));
    }
  });
  return result;
}

function text(node: React.ReactNode): string {
  return React.Children.toArray(node)
    .map(child =>
      typeof child === "string" || typeof child === "number"
        ? String(child)
        : React.isValidElement(child)
          ? text((child as any).props.children)
          : "",
    )
    .join("");
}

function row(tree: React.ReactNode, id: string) {
  const element = elements(tree).find(el => el.key === id && el.props.onClick);
  if (!element) throw new Error(`Missing permission row ${id}`);
  return element;
}

function mawasimCardText(tree: React.ReactNode) {
  const cards = elements(tree).filter(
    el => el.key === "mawasim" && text(el).includes("عرض كافة المواسم"),
  );
  expect(cards).toHaveLength(1);
  expect(text(cards[0])).not.toContain("إنشاء أمر صرف لبرنامج مواسم");
  const disbursementCard = elements(tree).find(el => el.key === "disbursement_orders" && text(el).includes("إنشاء أمر صرف لبرنامج مواسم"));
  expect(disbursementCard).toBeDefined();
  return text(cards[0]);
}

describe("Mawasim permissions inside RBAC pages", () => {
  it("renders all three permissions inside the existing Mawasim card on /roles/new and toggles with dependencies", () => {
    state.route = "/roles/new";
    state.params = { id: "new" };
    let tree = render(RoleEdit);
    const cardText = mawasimCardText(tree);
    expect(cardText).toContain("مواسم");
    expect(cardText).toContain("إلغاء الاعتماد");
    expect(cardText).toContain("جدولة التنفيذ");
    expect(cardText).toContain("إصدار أمر الإغلاق");
    expect(cardText).toContain("إنشاء أوامر صرف");
    expect(row(tree, "mawasim.create_disbursements").props.className).toContain("pointer-events-none");
    expect(row(tree, "mawasim.create_direct_disbursements").props.className).toContain("pointer-events-none");

    // Disabled until mawasim.view and mawasim.view_requests are enabled
    expect(row(tree, "mawasim.revoke_approval").props.className).toContain("pointer-events-none");
    expect(row(tree, "mawasim.schedule_execution").props.className).toContain("pointer-events-none");
    expect(row(tree, "mawasim.issue_closing_order").props.className).toContain("pointer-events-none");

    row(tree, "mawasim.view").props.onClick();
    tree = render(RoleEdit);
    expect(row(tree, "mawasim.create_disbursements").props.className).not.toContain("pointer-events-none");
    expect(row(tree, "mawasim.create_direct_disbursements").props.className).not.toContain("pointer-events-none");
    row(tree, "mawasim.view_requests").props.onClick();
    tree = render(RoleEdit);

    expect(row(tree, "mawasim.revoke_approval").props.className).not.toContain("pointer-events-none");
    row(tree, "mawasim.revoke_approval").props.onClick();
    tree = render(RoleEdit);
    row(tree, "mawasim.schedule_execution").props.onClick();
    tree = render(RoleEdit);
    row(tree, "mawasim.issue_closing_order").props.onClick();
    tree = render(RoleEdit);

    // Unchecking view_requests cascades to revoke_approval, schedule_execution, issue_closing_order
    row(tree, "mawasim.view_requests").props.onClick();
    tree = render(RoleEdit);
    expect(row(tree, "mawasim.revoke_approval").props.className).toContain("pointer-events-none");
    expect(row(tree, "mawasim.schedule_execution").props.className).toContain("pointer-events-none");
    expect(row(tree, "mawasim.issue_closing_order").props.className).toContain("pointer-events-none");
  });

  it("loads, renders, toggles, and saves all three permissions on dynamic custom role edit route /roles/:id/edit", () => {
    state.route = "/roles/custom_role_1781420621086/edit";
    state.params = { id: "custom_role_1781420621086" };
    state.data["permissions.getRole"] = {
      id: "custom_role_1781420621086",
      nameAr: "دور مخصص",
      isSystem: false,
    };
    state.data["permissions.getRolePermissions"] = ["mawasim.view", "mawasim.view_requests"];

    let tree = render(RoleEdit);
    const cardText = mawasimCardText(tree);
    expect(cardText).toContain("إلغاء الاعتماد");
    expect(cardText).toContain("جدولة التنفيذ");
    expect(cardText).toContain("إصدار أمر الإغلاق");

    row(tree, "mawasim.revoke_approval").props.onClick();
    tree = render(RoleEdit);
    row(tree, "mawasim.schedule_execution").props.onClick();
    tree = render(RoleEdit);
    row(tree, "mawasim.issue_closing_order").props.onClick();
    tree = render(RoleEdit);
    row(tree, "mawasim.create_direct_disbursements").props.onClick();
    tree = render(RoleEdit);

    const saveBtn = elements(tree).find(el => el.props.onClick && text(el).includes("حفظ التغييرات"));
    expect(saveBtn).toBeDefined();
    saveBtn!.props.onClick();
    expect(state.mutations).toContainEqual({
      path: "permissions.updateRole",
      input: expect.objectContaining({
        roleId: "custom_role_1781420621086",
        permissions: expect.arrayContaining([
          "mawasim.view",
          "mawasim.view_requests",
          "mawasim.revoke_approval",
          "mawasim.schedule_execution",
          "mawasim.issue_closing_order",
          "mawasim.create_direct_disbursements",
        ]),
      }),
    });
  });

  it("renders, toggles, and saves all three permissions on base role page /staff/roles/:role", () => {
    state.route = "/staff/roles/board_chairman";
    state.params = { id: "board_chairman" };
    state.data["permissions.getRoles"] = [{ id: "board_chairman", nameAr: "رئيس مجلس الإدارة", isSystem: true }];
    state.data["permissions.getRolePermissions"] = ["mawasim.view", "mawasim.view_requests"];

    let tree = render(RolePermissions);
    const cardText = mawasimCardText(tree);
    expect(cardText).toContain("إلغاء الاعتماد");
    expect(cardText).toContain("جدولة التنفيذ");
    expect(cardText).toContain("إصدار أمر الإغلاق");

    row(tree, "mawasim.schedule_execution").props.onClick();
    tree = render(RolePermissions);
    row(tree, "mawasim.issue_closing_order").props.onClick();
    tree = render(RolePermissions);
    row(tree, "mawasim.create_direct_disbursements").props.onClick();
    tree = render(RolePermissions);

    const saveBtn = elements(tree).find(el => el.props.onClick && text(el).includes("حفظ التغييرات"));
    saveBtn!.props.onClick();
    expect(state.mutations).toContainEqual({
      path: "permissions.updateRole",
      input: {
        roleId: "board_chairman",
        permissions: expect.arrayContaining([
          "mawasim.view",
          "mawasim.view_requests",
          "mawasim.schedule_execution",
          "mawasim.issue_closing_order",
          "mawasim.create_direct_disbursements",
        ]),
      },
    });
  });

  it("renders, overrides, and saves all three permissions on user permissions page /users/:id/permissions", () => {
    state.route = "/users/1/permissions";
    state.params = { id: "1" };
    state.data["permissions.getUserRolePermissions"] = ["mawasim.view", "mawasim.view_requests"];

    let tree = render(UserPermissions);
    const cardText = mawasimCardText(tree);
    expect(cardText).toContain("إلغاء الاعتماد");
    expect(cardText).toContain("جدولة التنفيذ");
    expect(cardText).toContain("إصدار أمر الإغلاق");

    row(tree, "mawasim.revoke_approval").props.onClick();
    tree = render(UserPermissions);
    row(tree, "mawasim.schedule_execution").props.onClick();
    tree = render(UserPermissions);
    row(tree, "mawasim.issue_closing_order").props.onClick();
    tree = render(UserPermissions);
    row(tree, "mawasim.create_direct_disbursements").props.onClick();
    tree = render(UserPermissions);

    const saveBtn = elements(tree).find(el => el.props.onClick && text(el).includes("حفظ التغييرات"));
    expect(saveBtn).toBeDefined();
    saveBtn!.props.onClick();
    expect(state.mutations).toContainEqual({
      path: "permissions.setUserDirectPermissions",
      input: {
        userId: 1,
        permissions: expect.arrayContaining([
          expect.objectContaining({ permissionId: "mawasim.revoke_approval", granted: true }),
          expect.objectContaining({ permissionId: "mawasim.schedule_execution", granted: true }),
          expect.objectContaining({ permissionId: "mawasim.issue_closing_order", granted: true }),
          expect.objectContaining({ permissionId: "mawasim.create_direct_disbursements", granted: true }),
        ]),
      },
    });
  });
});
