import { Router, Response } from "express";
import db from "../firebase";
import { authenticateJWT, requireRole, AuthenticatedRequest } from "../middleware/auth";
import {
  ALL_PERMISSIONS,
  ALL_ROLES,
  PERMISSION_DESCRIPTIONS,
  ROLE_DEFAULT_PERMISSIONS,
  isStaffRole,
} from "../config/rbac";
import { getAuditLogs, recordAuditLog, sanitizeAuditDetails } from "../utils/auditLogger";

const router = Router();

// RBAC Metadata (Authenticated admin/staff can inspect role names & permission descriptions)
router.get("/admin/rbac/meta", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user || !isStaffRole(req.user.role)) {
    return res.status(403).json({ error: "Access denied: staff access required" });
  }
  return res.json({
    roles: ALL_ROLES,
    permissions: ALL_PERMISSIONS,
    descriptions: PERMISSION_DESCRIPTIONS,
    roleDefaults: ROLE_DEFAULT_PERMISSIONS,
  });
});

// Get redacted audit logs (SuperAdmin ONLY - all other roles get 403 Forbidden)
router.get(
  ["/admin/audit-logs", "/audit-logs"],
  authenticateJWT as any,
  requireRole(["SuperAdmin"]) as any,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const limit = Math.min(500, Math.max(10, Number(req.query.limit) || 200));
      const persistentLogs = await getAuditLogs(limit);

      // Merge any legacy entries from db.collection("audit_logs") safely redacted
      let legacyLogs: any[] = [];
      try {
        const snapshot = await db.collection("audit_logs").get();
        snapshot.forEach((doc) => {
          const d = doc.data() as any;
          legacyLogs.push({
            id: doc.id,
            actorId: d.actorId || "legacy",
            actorEmail: d.actorEmail || d.userName || "admin",
            actorRole: d.actorRole || d.userRole || "Admin",
            action: d.action || "LEGACY_EVENT",
            resourceType: d.resourceType || "System",
            resourceId: d.resourceId || doc.id,
            summary: d.summary || d.action || "Legacy audit log",
            details: d.details ? sanitizeAuditDetails(d.details) : undefined,
            ip: d.ip || d.ipAddress,
            timestamp: d.timestamp || new Date().toISOString(),
          });
        });
      } catch {
        // non-fatal
      }

      const seen = new Set(persistentLogs.map((l) => l.id));
      const merged = [
        ...persistentLogs,
        ...legacyLogs.filter((l) => !seen.has(l.id)),
      ]
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, limit);

      res.json(merged);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  }
);

// Record audit entry manually (sanitized against secrets)
router.post("/admin/audit-logs", authenticateJWT as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || !isStaffRole(req.user.role)) {
      return res.status(403).json({ error: "Access denied" });
    }
    const { action, resourceType, resourceId, summary, details } = req.body || {};
    if (!action) {
      return res.status(400).json({ error: "Action description required" });
    }
    const entry = await recordAuditLog({
      req,
      action: String(action),
      resourceType: String(resourceType || "AdminAction"),
      resourceId: String(resourceId || ""),
      summary: String(summary || action),
      details: details && typeof details === "object" ? details : details ? { note: String(details) } : undefined,
    });
    res.status(201).json(entry);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
