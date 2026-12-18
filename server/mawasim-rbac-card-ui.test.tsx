import React from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MAWASIM_REQUEST_ACTION_PERMISSIONS } from "../shared/mawasimPermissions";

const state = vi.hoisted(() => ({
  slots: [] as any[],
  cursor: 0,
  effects: [] as (() => void)[],
  dirty: false,
  routeId: "super_admin",
  data: {} as Record<string, any>,
}));

vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  const changed = (a: any[] | undefined, b: any[] | undefined) =>
    !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  return {
    ...actual,
    useState: (initial: any) => {
      const index = state.cursor++;
      if (!state.slots[index]) state.slots[index] = { value: typeof initial === "function" ? initial() : initial };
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
  useAuth: () => ({ user: { id: 0, role: "super_admin", permissions: ["*"] } }),
}));
vi.mock("wouter", () => ({
  useRoute: (path: string) => {
    if (path.startsWith("/users")) return [true, { id: "1" }];
    if (path === "/roles/new") return [state.routeId === "new", {}];
    if (path === "/roles/:id/edit") return [state.routeId !== "new", { id: state.routeId }];
    return [true, { id: state.routeId }];
  },
  useLocation: () => ["/staff", vi.fn()],
}));
vi.mock("@/lib/trpc", () => {
  function proxy(path: string[] = []): any {
    return new Proxy(() => undefined, {
      get: (_target, name: string) => {
        if (name === "useQuery") {
          return (_input: any, options: any = {}) => ({
            data: options.enabled === false ? undefined : state.data[path.join(".")],
            isLoading: false,
          });
        }
        if (name === "useMutation") return () => ({ mutate: vi.fn(), isPending: false });
        if (name === "useUtils") return () => proxy();
        return proxy([...path, name]);
      },
    });
  }
  return { trpc: proxy() };
});

let pages: Record<string, () => React.ReactNode>;

beforeAll(async () => {
  vi.stubGlobal("React", React);
  pages = {
    RoleEditNew: (await import("../client/src/pages/RoleEdit")).default,
    RoleEditCustom: (await import("../client/src/pages/RoleEdit")).default,
    RolePermissions: (await import("../client/src/pages/RolePermissions")).default,
    UserPermissions: (await import("../client/src/pages/UserPermissions")).default,
  };
});

beforeEach(() => {
  state.slots = [];
  state.cursor = 0;
  state.effects = [];
  state.dirty = false;
  state.routeId = "super_admin";
  const selected = ["mawasim.view", "mawasim.view_requests"];
  const customRole = { id: "custom_role_1782583002382", roleId: "custom_role_1782583002382", nameAr: "دور مخصص", roleName: "دور مخصص", isSystem: false };
  const baseRole = { id: "projects_office", roleId: "projects_office", nameAr: "مكتب المشاريع", roleName: "مكتب المشاريع", isSystem: true };
  state.data = {
    "permissions.getRole": customRole,
    "permissions.getRoles": [customRole, baseRole],
    "permissions.getRolePermissions": selected,
    "users.getById": { id: 1, role: "projects_office", name: "User" },
    "permissions.getUserRoles": [customRole],
    "permissions.getUserRolePermissions": selected,
    "permissions.getUserPermissions": selected,
    "permissions.getUserDirectPermissions": [],
    "permissions.getStructure": [],
  };
});

function render(page: string): React.ReactNode {
  if (page === "RoleEditNew") state.routeId = "new";
  else if (page === "RoleEditCustom") state.routeId = "custom_role_1782583002382";
  else state.routeId = "projects_office";

  for (let i = 0; i < 8; i++) {
    state.cursor = 0;
    state.effects = [];
    state.dirty = false;
    const tree = pages[page]();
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

function checked(tree: React.ReactNode, id: string) {
  return elements(row(tree, id)).some(
    el => el.props.className?.includes("w-4.5") && el.props.className.includes("text-white"),
  );
}

describe.each(["RoleEditNew", "RoleEditCustom", "RolePermissions", "UserPermissions"])(
  "Mawasim card permissions on %s",
  page => {
    it("renders all three new Mawasim permissions inside the Seasons card and toggles them independently", () => {
      const expectedLabels: Record<string, string> = {
        "mawasim.revoke_approval": "إلغاء الاعتماد",
        "mawasim.schedule_execution": "جدولة التنفيذ",
        "mawasim.issue_closing_order": "إصدار أمر الإغلاق",
      };

      for (const targetId of Object.keys(expectedLabels)) {
        state.slots = [];
        let tree = render(page);
        if (page === "RoleEditNew") {
          row(tree, "mawasim.view").props.onClick();
          tree = render(page);
          row(tree, "mawasim.view_requests").props.onClick();
          tree = render(page);
        }

        // Verify inside the Mawasim card
        const mawasimCard = elements(tree).find(
          el => el.key === "mawasim" && text(el).includes("مواسم"),
        );
        expect(mawasimCard).toBeDefined();
        expect(text(mawasimCard)).toContain(expectedLabels[targetId]);

        expect(checked(tree, targetId)).toBe(false);
        row(tree, targetId).props.onClick();
        tree = render(page);
        expect(checked(tree, targetId)).toBe(true);

        // Other request action permissions remain unchecked
        for (const otherId of MAWASIM_REQUEST_ACTION_PERMISSIONS.filter(id => id !== targetId)) {
          expect(checked(tree, otherId)).toBe(false);
        }

        // Revoking mawasim.view_requests cascades and clears the dependent permission
        row(tree, "mawasim.view_requests").props.onClick();
        tree = render(page);
        expect(checked(tree, targetId)).toBe(false);
      }
    });
  },
);
