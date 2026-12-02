import fs from "fs";
import path from "path";
import prisma from "../prisma";

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  details?: Record<string, any>;
  ip?: string;
  userAgent?: string;
  timestamp: string;
}

const AUDIT_SETTING_KEY = "AUDIT_LOGS_REGISTRY";
const AUDIT_FILE_PATH = path.resolve(__dirname, "../../data/audit_logs.json");
const MAX_ENTRIES = 1000;

const SENSITIVE_KEY_REGEX =
  /password|passwd|passhash|token|jwt|secret|apikey|api_key|authorization|cookie|signature|otp|credential|clientsecret|privatekey/i;

export function sanitizeAuditDetails(input: any, depth = 0): any {
  if (input === null || input === undefined) return input;
  if (depth > 4) return "[Truncated]";
  if (typeof input === "string") {
    if (input.length > 500) return input.slice(0, 500) + "...";
    return input;
  }
  if (typeof input !== "object") return input;
  if (Array.isArray(input)) {
    return input.slice(0, 25).map((item) => sanitizeAuditDetails(item, depth + 1));
  }
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEY_REGEX.test(k)) {
      clean[k] = "[REDACTED]";
    } else {
      clean[k] = sanitizeAuditDetails(v, depth + 1);
    }
  }
  return clean;
}

function readLogsFromFile(): AuditLogEntry[] {
  try {
    if (!fs.existsSync(AUDIT_FILE_PATH)) return [];
    const raw = fs.readFileSync(AUDIT_FILE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLogsToFile(entries: AuditLogEntry[]): void {
  try {
    const dir = path.dirname(AUDIT_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(AUDIT_FILE_PATH, JSON.stringify(entries.slice(0, MAX_ENTRIES), null, 2), "utf8");
  } catch (err) {
    console.warn("[AuditLog] File write error:", (err as Error).message);
  }
}

export async function getAuditLogs(limit = 200): Promise<AuditLogEntry[]> {
  const fileLogs = readLogsFromFile();
  if (fileLogs.length > 0) {
    return fileLogs.slice(0, limit);
  }
  try {
    const row = await prisma.setting.findUnique({ where: { key: AUDIT_SETTING_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed)) {
        return parsed.slice(0, limit);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export async function recordAuditLog(params: {
  req?: any;
  actorId?: string;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  summary: string;
  details?: Record<string, any>;
}): Promise<AuditLogEntry | null> {
  try {
    const actor = params.req?.user || {};
    const entry: AuditLogEntry = {
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      actorId: String(params.actorId || actor.id || "system"),
      actorEmail: String(params.actorEmail || actor.email || "system"),
      actorRole: String(params.actorRole || actor.role || "System"),
      action: String(params.action),
      resourceType: String(params.resourceType),
      resourceId: String(params.resourceId || ""),
      summary: String(params.summary).slice(0, 300),
      details: params.details ? sanitizeAuditDetails(params.details) : undefined,
      ip: params.req?.ip || params.req?.headers?.["x-forwarded-for"] || undefined,
      userAgent: params.req?.headers?.["user-agent"]
        ? String(params.req.headers["user-agent"]).slice(0, 180)
        : undefined,
      timestamp: new Date().toISOString(),
    };

    const existing = await getAuditLogs(MAX_ENTRIES);
    const updated = [entry, ...existing].slice(0, MAX_ENTRIES);
    writeLogsToFile(updated);

    // Mirror latest 250 entries in Setting table so it survives even stateless restarts
    await prisma.setting.upsert({
      where: { key: AUDIT_SETTING_KEY },
      update: { value: JSON.stringify(updated.slice(0, 250)) },
      create: { key: AUDIT_SETTING_KEY, value: JSON.stringify(updated.slice(0, 250)) },
    }).catch(() => {});

    return entry;
  } catch (err) {
    console.warn("[AuditLog] Failed to record entry:", (err as Error).message);
    return null;
  }
}
