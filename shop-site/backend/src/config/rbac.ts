import prisma from "../prisma";

export const RBAC_SETTING_KEY = "RBAC_USER_PERMISSIONS";

export const ALL_ROLES = [
  "SuperAdmin",
  "ProductManager",
  "OrderManager",
  "InventoryManager",
  "ContentManager",
  "SupportStaff",
] as const;

export type StaffRole = (typeof ALL_ROLES)[number];

export const ALL_PERMISSIONS = [
  "products.view",
  "products.create",
  "products.edit",
  "products.delete",
  "products.publish",
  "products.images.upload",
  "products.variants.manage",
  "categories.manage",
  "inventory.manage",
  "orders.view",
  "orders.update",
  "customers.view",
  "banners.manage",
  "users.manage",
  "settings.manage",
  "reports.view",
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

export const PERMISSION_DESCRIPTIONS: Record<Permission, string> = {
  "products.view": "View product catalog in admin",
  "products.create": "Create new products",
  "products.edit": "Edit product details, pricing & SEO",
  "products.delete": "Delete products",
  "products.publish": "Publish / unpublish or toggle campaign badges",
  "products.images.upload": "Upload, replace & remove product/variant images",
  "products.variants.manage": "Add, edit & remove product variants (Shade, Size, Weight, etc.)",
  "categories.manage": "Create, edit & delete categories and brands",
  "inventory.manage": "Restock, adjust inventory levels & view low-stock logs",
  "orders.view": "View customer orders and order details",
  "orders.update": "Confirm orders, assign couriers, and update order status",
  "customers.view": "View customer profiles & support directory",
  "banners.manage": "Add, replace, reorder & delete homepage banners and cards",
  "users.manage": "Manage staff accounts, roles, permissions & active status",
  "settings.manage": "Configure store settings, rewards & integrations",
  "reports.view": "View analytics, reports & admin dashboard summaries",
};

export const ROLE_DEFAULT_PERMISSIONS: Record<string, Permission[]> = {
  SuperAdmin: [...ALL_PERMISSIONS],
  Admin: [
    "products.view",
    "products.create",
    "products.edit",
    "products.delete",
    "products.publish",
    "products.images.upload",
    "products.variants.manage",
    "categories.manage",
    "inventory.manage",
    "orders.view",
    "orders.update",
    "customers.view",
    "banners.manage",
    "reports.view",
  ],
  Manager: [
    "products.view",
    "products.create",
    "products.edit",
    "products.publish",
    "products.images.upload",
    "products.variants.manage",
    "categories.manage",
    "inventory.manage",
    "orders.view",
    "orders.update",
    "customers.view",
    "banners.manage",
    "reports.view",
  ],
  ProductManager: [
    "products.view",
    "products.create",
    "products.edit",
    "products.delete",
    "products.publish",
    "products.images.upload",
    "products.variants.manage",
    "categories.manage",
    "reports.view",
  ],
  OrderManager: [
    "orders.view",
    "orders.update",
    "customers.view",
    "reports.view",
  ],
  InventoryManager: [
    "products.view",
    "inventory.manage",
    "reports.view",
  ],
  ContentManager: [
    "banners.manage",
    "products.view",
    "categories.manage",
  ],
  SupportStaff: [
    "orders.view",
    "customers.view",
  ],
  Salesman: ["orders.view", "orders.update", "customers.view"],
  Rider: ["orders.view", "orders.update"],
  Customer: [],
  User: [],
};

const ROLE_ALIAS_MAP: Record<string, string> = {
  superadmin: "SuperAdmin",
  admin: "Admin",
  manager: "Manager",
  productmanager: "ProductManager",
  ordermanager: "OrderManager",
  inventorymanager: "InventoryManager",
  contentmanager: "ContentManager",
  editor: "ContentManager",
  contenteditor: "ContentManager",
  supportstaff: "SupportStaff",
  support: "SupportStaff",
  salesman: "Salesman",
  rider: "Rider",
  customer: "Customer",
  user: "User",
};

export function normalizeRole(role?: string | null): string {
  const key = String(role || "Customer")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  return ROLE_ALIAS_MAP[key] || role || "Customer";
}

export function isStaffRole(role?: string | null): boolean {
  const norm = normalizeRole(role);
  return norm !== "Customer" && norm !== "User";
}

export function isAccountActive(status?: string | null): boolean {
  const s = String(status || "Active").trim().toLowerCase();
  return (
    s !== "disabled" &&
    s !== "inactive" &&
    s !== "suspended" &&
    s !== "banned" &&
    s !== "blocked" &&
    s !== "fraud"
  );
}

interface RbacRegistry {
  customPermissionsByUser: Record<string, Permission[]>;
}

let cachedRegistry: RbacRegistry | null = null;
let cacheLoadedAt = 0;

export function invalidateRbacCache(): void {
  cachedRegistry = null;
  cacheLoadedAt = 0;
}

async function loadRegistry(): Promise<RbacRegistry> {
  const now = Date.now();
  if (cachedRegistry && now - cacheLoadedAt < 5000) {
    return cachedRegistry;
  }
  try {
    const row = await prisma.setting.findUnique({ where: { key: RBAC_SETTING_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (parsed && typeof parsed === "object") {
        cachedRegistry = {
          customPermissionsByUser: parsed.customPermissionsByUser || {},
        };
        cacheLoadedAt = now;
        return cachedRegistry;
      }
    }
  } catch {
    // fallback safely
  }
  return { customPermissionsByUser: {} };
}

async function saveRegistry(reg: RbacRegistry): Promise<void> {
  cachedRegistry = reg;
  cacheLoadedAt = Date.now();
  await prisma.setting.upsert({
    where: { key: RBAC_SETTING_KEY },
    update: { value: JSON.stringify(reg) },
    create: { key: RBAC_SETTING_KEY, value: JSON.stringify(reg) },
  });
}

export async function getUserCustomPermissions(userId: string): Promise<Permission[] | null> {
  if (!userId) return null;
  const reg = await loadRegistry();
  const entry = reg.customPermissionsByUser[String(userId)];
  if (!Array.isArray(entry)) return null;
  return entry.filter((p): p is Permission => (ALL_PERMISSIONS as readonly string[]).includes(p));
}

export async function setUserCustomPermissions(userId: string, permissions: string[] | null): Promise<Permission[]> {
  const reg = await loadRegistry();
  if (permissions === null) {
    delete reg.customPermissionsByUser[String(userId)];
    await saveRegistry(reg);
    return [];
  }
  const clean = Array.from(
    new Set(
      permissions.filter((p): p is Permission => (ALL_PERMISSIONS as readonly string[]).includes(p))
    )
  );
  reg.customPermissionsByUser[String(userId)] = clean;
  await saveRegistry(reg);
  return clean;
}

export async function resolveUserPermissions(userId: string, role?: string | null): Promise<Permission[]> {
  const normRole = normalizeRole(role);
  if (normRole === "SuperAdmin") {
    return [...ALL_PERMISSIONS];
  }
  const custom = await getUserCustomPermissions(userId);
  if (custom !== null) {
    return custom;
  }
  return [...(ROLE_DEFAULT_PERMISSIONS[normRole] || [])];
}

export function checkPermissionList(
  role: string | undefined,
  permissions: string[] | undefined,
  required: string | string[]
): boolean {
  if (normalizeRole(role) === "SuperAdmin") return true;
  const granted = new Set(permissions || []);
  const reqList = Array.isArray(required) ? required : [required];
  return reqList.some((perm) => granted.has(perm));
}
